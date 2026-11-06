"""建立 DEMO 資料：2 座溫室、6 個節點（1 實體＋5 模擬）、作物設定檔、告警規則、歷史資料。

⚠️ 會刪除並重建 SQLite 中的所有資料表。

用法（先啟用 .venv，在專案根目錄執行）：
    python server/scripts/seed_demo.py                 # 預設產生 3 天歷史資料
    python server/scripts/seed_demo.py --history-days 7
    python server/scripts/seed_demo.py --new-keys      # 重新產生所有裝置金鑰

裝置金鑰保存在 server/instance/demo_device_keys.json，重跑時會沿用（ESP32 不必重新燒錄）。
模擬器設定會寫到 tools/sim_nodes.yaml。
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = SERVER_DIR.parent
sys.path.insert(0, str(SERVER_DIR))

import yaml  # noqa: E402
from sqlalchemy import insert  # noqa: E402

from fernguard import clock  # noqa: E402
from fernguard.config import Config  # noqa: E402
from fernguard.extensions import create_all, db_session, drop_all, init_engine  # noqa: E402
from fernguard.models import AlertEvent, SensorReading  # noqa: E402
from fernguard.services import devices as device_service  # noqa: E402
from fernguard.services import settings as settings_service  # noqa: E402
from fernguard.services.auth import ensure_admin  # noqa: E402

KEYS_PATH = Path(Config.SQLITE_PATH).parent / "demo_device_keys.json"
SIM_CONFIG_PATH = PROJECT_DIR / "tools" / "sim_nodes.yaml"

ALL_SENSORS = ["temperature", "humidity", "light", "soil", "tds"]
ALL_ACTUATORS = ["led", "fan", "pump"]

GREENHOUSES = [
    {"id": "gh-a", "name": "蘭花一號溫室", "location": "東側園區", "profile": "phalaenopsis"},
    {"id": "gh-b", "name": "草莓二號溫室", "location": "西側園區", "profile": "strawberry"},
]

# climate：模擬器與歷史資料使用的環境參數
DEVICES = [
    {"id": "gh-a-01", "greenhouse_id": "gh-a", "name": "東側苗床", "zone": "A 區", "simulated": False,
     "sensors": ALL_SENSORS, "actuators": ALL_ACTUATORS,
     "climate": {"temp": 25.0, "temp_amp": 3.0, "humidity": 68, "soil": 1500, "tds": 520}},
    {"id": "gh-a-02", "greenhouse_id": "gh-a", "name": "西側苗床", "zone": "B 區", "simulated": True,
     "sensors": ALL_SENSORS, "actuators": ALL_ACTUATORS,
     "climate": {"temp": 26.0, "temp_amp": 3.5, "humidity": 65, "soil": 1300, "tds": 560}},
    {"id": "gh-a-03", "greenhouse_id": "gh-a", "name": "育苗區", "zone": "C 區", "simulated": True,
     "sensors": ["temperature", "humidity", "light", "soil"], "actuators": [],
     "climate": {"temp": 24.5, "temp_amp": 2.5, "humidity": 72, "soil": 1700, "tds": 0}},
    {"id": "gh-b-01", "greenhouse_id": "gh-b", "name": "高架床 1", "zone": "北側", "simulated": True,
     "sensors": ALL_SENSORS, "actuators": ["led", "fan"],
     "climate": {"temp": 22.0, "temp_amp": 4.0, "humidity": 72, "soil": 1400, "tds": 900}},
    {"id": "gh-b-02", "greenhouse_id": "gh-b", "name": "高架床 2", "zone": "中段", "simulated": True,
     "sensors": ALL_SENSORS, "actuators": [],
     "climate": {"temp": 21.5, "temp_amp": 3.5, "humidity": 74, "soil": 1450, "tds": 950}},
    {"id": "gh-b-03", "greenhouse_id": "gh-b", "name": "育苗盤", "zone": "南側", "simulated": True,
     "sensors": ["temperature", "humidity", "soil"], "actuators": [],
     "climate": {"temp": 21.0, "temp_amp": 3.0, "humidity": 76, "soil": 1600, "tds": 0}},
]


def load_keys(new_keys: bool) -> dict[str, str]:
    if KEYS_PATH.exists() and not new_keys:
        return json.loads(KEYS_PATH.read_text(encoding="utf-8"))
    return {}


def synth_point(climate: dict, ts: int, rng: random.Random) -> dict:
    """日夜週期：14 點最熱、凌晨 2 點最冷；濕度與溫度反向。"""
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--history-days", type=float, default=3, help="產生幾天的歷史資料（0 = 不產生）")
    parser.add_argument("--step", type=int, default=120, help="歷史資料間隔秒數（預設 120）")
    parser.add_argument("--new-keys", action="store_true", help="重新產生所有裝置金鑰")
    args = parser.parse_args()

    init_engine(Config.SQLITE_PATH)
    drop_all()
    create_all()
    now = clock.now()
    keys = load_keys(args.new_keys)
    rng = random.Random(42)

    with db_session() as session:
        device_service.seed_builtin_profiles(session)
        ensure_admin(session, Config.ADMIN_USERNAME, Config.ADMIN_PASSWORD)
        for gh in GREENHOUSES:
            greenhouse = device_service.create_greenhouse(
                session, {"id": gh["id"], "name": gh["name"], "location": gh["location"]}, actor="seed", now=now)
            settings_service.apply_profile(session, greenhouse, gh["profile"], apply=True, actor="seed", now=now)
        for dev in DEVICES:
            device, key = device_service.create_device(session, {
                "id": dev["id"], "greenhouse_id": dev["greenhouse_id"], "name": dev["name"], "zone": dev["zone"],
                "capabilities": {"sensors": dev["sensors"], "actuators": dev["actuators"]},
                "is_simulated": dev["simulated"],
            }, actor="seed", now=now, key=keys.get(dev["id"]))
            keys[dev["id"]] = key

    # ---- 歷史資料 ----
    total = 0
    if args.history_days > 0:
        start = now - int(args.history_days * 86400)
        with db_session() as session:
            for dev in DEVICES:
                rows = []
                for ts in range(start, now - 60, args.step):
                    point = synth_point(dev["climate"], ts, rng)
                    sensors = set(dev["sensors"])
                    if "tds" not in sensors:
                        point.update(tds_ppm=None, tds_voltage=None, tds_raw=None)
                    if "light" not in sensors:
                        point["light_raw"] = None
                    rows.append({"device_id": dev["id"], "ts": ts, "control_mode": "AUTO", "pump_cycles": 0,
                                 "led_state": False, "fan_state": False, "pump_state": False, **point})
                session.execute(insert(SensorReading), rows)
                total += len(rows)

            # 一筆昨天已解除的高溫事件，讓告警中心與歷史圖表有內容可展示
            if args.history_days >= 1:
                started = now - 86400 + 3600 * 2
                session.add(AlertEvent(
                    device_id="gh-b-01", metric="temperature", operator="gt", threshold=28, severity="critical",
                    status="resolved", started_at=started, acknowledged_at=started + 300, acknowledged_by="admin",
                    resolved_at=started + 2400, peak_value=30.6, last_value=26.9,
                    message="空氣溫度 29.2°C（高於 28°C，已持續 2 分鐘）", last_notified_at=started,
                ))

    # ---- 輸出金鑰與模擬器設定 ----
    KEYS_PATH.parent.mkdir(parents=True, exist_ok=True)
    KEYS_PATH.write_text(json.dumps(keys, indent=2, ensure_ascii=False), encoding="utf-8")
    sim_config = {
        "server": f"http://127.0.0.1:{Config.PORT}",
        "nodes": [
            {"id": d["id"], "key": keys[d["id"]], "name": d["name"], "sensors": list(d["sensors"]),
             "actuators": list(d["actuators"]), "climate": dict(d["climate"])}
            for d in DEVICES if d["simulated"]
        ],
        # 實體 ESP32 故障時，可把下面這個節點的 enabled 改成 true，由模擬器代替
        "standby_nodes": [
            {"id": d["id"], "key": keys[d["id"]], "name": d["name"], "sensors": list(d["sensors"]),
             "actuators": list(d["actuators"]), "climate": dict(d["climate"])}
            for d in DEVICES if not d["simulated"]
        ],
    }
    SIM_CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    SIM_CONFIG_PATH.write_text(
        "# 由 server/scripts/seed_demo.py 產生，內含裝置金鑰，請勿提交到版控\n"
        + yaml.safe_dump(sim_config, allow_unicode=True, sort_keys=False),
        encoding="utf-8",
    )

    real = next(d for d in DEVICES if not d["simulated"])
    print("✔ 已重建資料庫：", Config.SQLITE_PATH)
    print(f"✔ 溫室 {len(GREENHOUSES)} 座、裝置 {len(DEVICES)} 台、歷史資料 {total} 筆")
    print(f"✔ 管理員帳號：{Config.ADMIN_USERNAME}（密碼見 server/.env 的 ADMIN_PASSWORD）")
    print("✔ 模擬器設定：", SIM_CONFIG_PATH)
    print()
    print("實體 ESP32 請在 esp32/fernguard/secrets.h 設定：")
    print(f'  #define DEVICE_ID  "{real["id"]}"')
    print(f'  #define DEVICE_KEY "{keys[real["id"]]}"')


if __name__ == "__main__":
    main()
