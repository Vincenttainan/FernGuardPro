"""DEMO 溫室資料產生器（伺服器內建的模擬節點）。

`DEMO_GREENHOUSES` 列出的溫室中，標記為「模擬」的節點由伺服器自行產生資料，
不必另外開終端機執行 tools/simulator.py，網站一打開就是「在線」：

  - 啟動時補齊伺服器停機期間缺少的歷史資料，讓 24 小時／7 天曲線看起來持續運作
  - 之後每 2 秒上傳資料、每 1 秒讀取控制指令；環境模型、AUTO 遲滯控制、MANUAL 遠端控制
    與 tools/simulator.py 完全相同（直接重用它的 Node 類別）
  - 若外部模擬器正在替同一個節點上傳（例如 DEMO 時用 `heat gh-b-01 34 30` 製造告警），
    產生器會自動讓位，外部停止上傳約 10 秒後再接手，避免資料重複

只會處理 is_simulated = True 的節點：實體 ESP32 斷線時不會被假資料掩蓋。
"""
from __future__ import annotations

import importlib.util
import logging
import math
import random
import sys
import threading
from dataclasses import dataclass
from types import ModuleType
from typing import Any, Optional

from . import clock
from .config import PROJECT_DIR, Config
from .extensions import db_session
from .repositories import devices as device_repo
from .repositories import readings as reading_repo
from .services import control as control_service
from .services import telemetry as telemetry_service
from .services.notify import notifications

log = logging.getLogger("fernguard.demo")

SIMULATOR_PATH = PROJECT_DIR / "tools" / "simulator.py"
EXTERNAL_GRACE_SECONDS = 10   # 外部模擬器最後一次上傳後，多久沒有新資料才由產生器接手
RESCAN_SECONDS = 30           # 重新掃描 DEMO 溫室的節點清單（新增／刪除節點）
BACKFILL_STEP_SECONDS = 120   # 補齊歷史資料的間隔（與 seed_demo.py 相同）
BACKFILL_MAX_DAYS = 7
DEFAULT_CLIMATE = {"temp": 24.0, "temp_amp": 3.0, "humidity": 70.0, "soil": 1500, "tds": 600.0}

_started = False
_stop = threading.Event()


# ---------------------------------------------------------------- 歷史資料

def synth_point(climate: dict[str, float], ts: int, rng: random.Random) -> dict[str, Any]:
    """日夜週期：14 點最熱、凌晨 2 點最冷；濕度與溫度反向（seed_demo.py 也使用這個函式）。"""
    hour = (ts % 86400) / 3600 + 8  # 轉成台灣時間
    phase = math.cos((hour - 14) / 24 * 2 * math.pi)
    temp = climate["temp"] + climate["temp_amp"] * phase + rng.gauss(0, 0.25)
    humidity = min(98, max(20, climate["humidity"] - 6 * phase + rng.gauss(0, 1.2)))
    daylight = max(0.0, math.sin((hour % 24 - 6) / 12 * math.pi)) if 6 <= hour % 24 <= 18 else 0.0
    light = int(max(0, min(4095, 150 + 2600 * daylight + rng.gauss(0, 60))))
    soil = int(max(0, min(4095, climate["soil"] - 250 * ((ts // 3600) % 12) / 12 + rng.gauss(0, 25))))
    tds = climate["tds"] + rng.gauss(0, 8) if climate["tds"] else None
    return {
        "temperature": round(temp, 2), "humidity": round(humidity, 2), "light_raw": light, "soil_raw": soil,
        "tds_ppm": round(tds, 2) if tds else None, "tds_voltage": round(tds / 500, 3) if tds else None,
        "tds_raw": int(tds * 2.4) if tds else None,
    }


def history_row(device_id: str, sensors: set[str], climate: dict[str, float], ts: int,
                rng: random.Random) -> dict[str, Any]:
    point = synth_point(climate, ts, rng)
    if "tds" not in sensors:
        point.update(tds_ppm=None, tds_voltage=None, tds_raw=None)
    if "light" not in sensors:
        point["light_raw"] = None
    if "soil" not in sensors:
        point["soil_raw"] = None
    return {"device_id": device_id, "ts": ts, "control_mode": "AUTO", "pump_cycles": 0,
            "led_state": False, "fan_state": False, "pump_state": False, **point}


def _percentile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    return ordered[int(q * (len(ordered) - 1))]


def derive_climate(session: Any, device_id: str, sensors: set[str], now: int) -> dict[str, float]:
    """由最近 3 天的歷史資料推估環境參數，讓新產生的資料與既有曲線銜接。"""
    since = now - 3 * 86400
    climate = dict(DEFAULT_CLIMATE)
    temps = reading_repo.column_values(session, device_id, "temperature", since)
    if len(temps) >= 10:
        low, high = _percentile(temps, 0.1), _percentile(temps, 0.9)
        climate["temp"] = round((low + high) / 2, 2)
        climate["temp_amp"] = round(max(0.5, (high - low) / 2), 2)
    for key, column in (("humidity", "humidity"), ("soil", "soil_raw"), ("tds", "tds_ppm")):
        values = reading_repo.column_values(session, device_id, column, since)
        if len(values) >= 10:
            climate[key] = round(_percentile(values, 0.5), 2)
    if "tds" not in sensors:
        climate["tds"] = 0.0
    return climate


def backfill_history(session: Any, device_id: str, sensors: set[str], climate: dict[str, float],
                     now: int) -> int:
    """補齊最後一筆歷史資料到現在之間的空白（伺服器停機期間）。"""
    floor = now - min(BACKFILL_MAX_DAYS, Config.RETENTION_DAYS) * 86400
    last = reading_repo.last_reading_ts(session, device_id)
    start = max(floor, (last or floor) + BACKFILL_STEP_SECONDS)
    end = now - Config.HISTORY_INTERVAL_SECONDS
    rng = random.Random(f"{device_id}:{start}")
    rows = [history_row(device_id, sensors, climate, ts, rng) for ts in range(start, end, BACKFILL_STEP_SECONDS)]
    reading_repo.add_readings(session, rows)
    return len(rows)


# ---------------------------------------------------------------- 即時模擬節點

def load_simulator() -> ModuleType:
    """載入 tools/simulator.py，重用它的環境模型與韌體邏輯。"""
    name = "fernguard_tools_simulator"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, SIMULATOR_PATH)
    if spec is None or spec.loader is None:
        raise ImportError(f"無法載入 {SIMULATOR_PATH}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module  # dataclass 需要在 sys.modules 找到模組
    spec.loader.exec_module(module)
    return module


def make_node_class(sim: ModuleType) -> type:
    class InProcessNode(sim.Node):
        """不經 HTTP，直接呼叫伺服器服務層的模擬節點。"""

        def __post_init__(self) -> None:
            super().__post_init__()
            self.yielded = False             # 外部模擬器正在上傳
            self.own_seen: Optional[int] = None  # 自己最後一次寫入的 last_seen_at

        def step_environment(self) -> None:
            super().step_environment()
            # 長時間執行時：土壤濕度緩慢回到基準值（模擬人工澆灌），避免沒有水泵的節點一路乾到 0
            if not self.scenario.drying:
                self.soil += int(round((self.climate.get("soil", 1500) - self.soil) * 0.02))
            # 光感測器量測環境光，不受自身補光 LED 影響（避免夜間 LED 每 2 秒開關一次）
            if self.led:
                self.light = max(0, self.light - 900)

        def poll_control(self) -> None:
            if self.pump or self.offline() or self.yielded:
                return
            try:
                with db_session() as session:
                    device = device_repo.get_device(session, self.id)
                    if device is None:
                        return
                    now = clock.now()
                    ctrl = control_service.ensure_control(session, device, now)
                    settings = control_service.ensure_settings(session, device, now)
                    csv = control_service.render_csv(ctrl, settings)
            except Exception as error:  # noqa: BLE001 模擬節點不可中斷
                self.stats["poll_err"] += 1
                self.last_error = f"poll: {error.__class__.__name__}"
                return
            self.apply_control_csv(csv)

        def post_data(self) -> None:
            if self.pump or self.offline():
                return
            try:
                with db_session() as session:
                    device = device_repo.get_device(session, self.id)
                    if device is None:
                        return
                    now = clock.now()
                    seen = device.last_seen_at
                    external = (seen is not None and seen != self.own_seen
                                and now - seen <= EXTERNAL_GRACE_SECONDS)
                    if external != self.yielded:
                        self.yielded = external
                        log.info("%s：%s", self.id, "偵測到外部模擬器，暫停內建資料" if external else "由內建資料接手")
                    if external:
                        return
                    items = telemetry_service.ingest(session, device, self.build_payload(), now=now,
                                                     remote_ip="127.0.0.1")
                    self.own_seen = now
                notifications.dispatch(items)
                self.stats["post_ok"] += 1
            except Exception as error:  # noqa: BLE001
                self.stats["post_err"] += 1
                self.last_error = f"post: {error.__class__.__name__}"
                if self.stats["post_err"] == 1:
                    log.exception("%s：產生 DEMO 資料失敗", self.id)

    return InProcessNode


@dataclass
class _Running:
    node: Any
    stop: threading.Event
    thread: threading.Thread


def _demo_devices(greenhouses: set[str]) -> dict[str, dict[str, Any]]:
    with db_session() as session:
        return {
            d.id: {"name": d.name, "sensors": list(d.capabilities.get("sensors", [])),
                   "actuators": list(d.capabilities.get("actuators", []))}
            for d in device_repo.list_devices(session)
            if d.is_simulated and d.greenhouse_id in greenhouses
        }


def prepare_node(node_cls: type, device_id: str, spec: dict[str, Any], now: int) -> tuple[Any, int]:
    """推估環境參數、補齊歷史資料，回傳 (節點, 補上的筆數)。"""
    sensors = set(spec["sensors"])
    with db_session() as session:
        climate = derive_climate(session, device_id, sensors, now)
        added = backfill_history(session, device_id, sensors, climate, now)
    node = node_cls(id=device_id, key="", name=spec["name"], sensors=spec["sensors"], actuators=spec["actuators"],
                    climate=climate, server="in-process")
    return node, added


def _manager(greenhouses: set[str]) -> None:
    try:
        node_cls = make_node_class(load_simulator())
    except Exception:  # noqa: BLE001
        log.exception("無法載入 %s，DEMO 資料產生器未啟動", SIMULATOR_PATH)
        return
    running: dict[str, _Running] = {}
    while not _stop.is_set():
        try:
            wanted = _demo_devices(greenhouses)
            for device_id in [d for d in running if d not in wanted]:
                running.pop(device_id).stop.set()
                log.info("%s：已移出 DEMO 溫室，停止產生資料", device_id)
            for device_id, spec in wanted.items():
                if device_id in running:
                    continue
                node, added = prepare_node(node_cls, device_id, spec, clock.now())
                stop = threading.Event()
                thread = threading.Thread(target=node.run, args=(stop,), name=f"demo-{device_id}", daemon=True)
                thread.start()
                running[device_id] = _Running(node, stop, thread)
                log.info("%s：開始產生 DEMO 資料（補齊歷史 %d 筆，基準 %.1f°C）", device_id, added,
                         node.climate["temp"])
        except Exception:  # noqa: BLE001 背景工作不可中斷
            log.exception("DEMO 資料產生器掃描失敗")
        _stop.wait(RESCAN_SECONDS)
    for item in running.values():
        item.stop.set()


def parse_greenhouses(raw: str) -> set[str]:
    return {part.strip() for part in (raw or "").split(",") if part.strip()}


def start(config: Any) -> None:
    global _started
    greenhouses = parse_greenhouses(config.get("DEMO_GREENHOUSES", ""))
    if _started or not greenhouses:
        return
    _started = True
    _stop.clear()
    threading.Thread(target=_manager, args=(greenhouses,), name="fernguard-demo", daemon=True).start()
    log.info("DEMO 資料產生器已啟動：%s", ", ".join(sorted(greenhouses)))


def stop() -> None:
    _stop.set()
