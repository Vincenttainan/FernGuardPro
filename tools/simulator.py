"""FernGuard Pro 多節點 ESP32 模擬器（實作計畫 7.3）。

每個模擬節點完全照韌體協定運作：
  - 每 1 秒 GET  /api/v1/node/<id>/control（12 欄 CSV）
  - 每 2 秒 POST /api/v1/node/<id>/telemetry（JSON）
並執行與韌體相同的 AUTO 遲滯控制與水泵安全限制。

用法（先啟用 .venv）：
  python tools/simulator.py                          # 讀取 tools/sim_nodes.yaml（seed_demo.py 產生）
  python tools/simulator.py --standby                # 連同實體節點 gh-a-01 一起模擬（ESP32 故障時備援）
  python tools/simulator.py --run "heat gh-b-01 38 60"   # 啟動後自動執行指令（多個指令用 ; 分隔）
  python tools/simulator.py --stress 20 --duration 600 --admin-password <pw>   # 壓力測試

互動指令：
  heat <id> <目標°C> [秒數=120]   在指定秒數內升溫到目標溫度並維持
  cool <id>                       解除升溫情境（回到正常日夜變化）
  dry <id>                        土壤持續變乾
  humid <id> <目標%> [秒數=120]   濕度移動到目標值
  offline <id> <秒數>             停止回報指定秒數
  fault <id> <秒數>               溫濕度感測器故障（回報 null）指定秒數
  reset <id|all>                  清除所有情境
  status                          顯示所有節點狀態
  quit                            結束
"""
from __future__ import annotations

import argparse
import math
import random
import shlex
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import requests
import yaml

DEFAULT_CONFIG = Path(__file__).resolve().parent / "sim_nodes.yaml"

# 與韌體相同的常數
SENSOR_INTERVAL = 2.0
CONTROL_INTERVAL = 1.0
CONTROL_TIMEOUT = 15.0
PUMP_STARTUP_DELAY = 10.0
DRY_CONFIRM_COUNT = 3
HARD_MAX_PUMP_DURATION = 2000
HARD_MIN_PUMP_COOLDOWN = 60000
HARD_MAX_PUMP_CYCLES = 3
FIRMWARE_VERSION = "sim-1.1.0"

print_lock = threading.Lock()


def log(msg: str) -> None:
    with print_lock:
        print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


@dataclass
class AutoSettings:
    light_on: int = 500
    light_off: int = 600
    fan_on: float = 30.0
    fan_off: float = 28.0
    soil_dry: int = 500
    pump_duration_ms: int = 2000
    pump_cooldown_ms: int = 60000
    max_cycles: int = 3

    def valid(self) -> bool:  # 對應韌體 validSettings()
        return (0 <= self.light_on < self.light_off <= 4095
                and -40 <= self.fan_off < self.fan_on <= 80
                and 0 <= self.soil_dry <= 4095
                and 1000 <= self.pump_duration_ms <= HARD_MAX_PUMP_DURATION
                and HARD_MIN_PUMP_COOLDOWN <= self.pump_cooldown_ms <= 3_600_000
                and 1 <= self.max_cycles <= HARD_MAX_PUMP_CYCLES)


@dataclass
class Scenario:
    heat_target: Optional[float] = None
    heat_start: float = 0.0
    heat_seconds: float = 120.0
    heat_from: float = 0.0
    humid_target: Optional[float] = None
    humid_start: float = 0.0
    humid_seconds: float = 120.0
    humid_from: float = 0.0
    drying: bool = False
    offline_until: float = 0.0
    fault_until: float = 0.0


@dataclass
class Node:
    id: str
    key: str
    name: str
    sensors: list[str]
    actuators: list[str]
    climate: dict[str, float]
    server: str
    boot: float = field(default_factory=time.monotonic)
    rng: random.Random = field(default_factory=random.Random)

    # 感測值
    temperature: float = 25.0
    humidity: float = 65.0
    light: int = 800
    soil: int = 1500
    tds: float = 500.0
    # 輸出
    led: bool = False
    fan: bool = False
    pump: bool = False
    # 模式
    manual: bool = False
    manual_led: bool = False
    manual_fan: bool = False
    settings: AutoSettings = field(default_factory=AutoSettings)
    # 水泵
    pump_start: float = 0.0
    pump_stop: float = 0.0
    pump_has_stopped: bool = False
    pump_cycles: int = 0
    dry_count: int = 0
    last_pump_request: int = 0
    pump_synced: bool = False
    last_control_ok: float = 0.0
    fan_effect: float = 0.0
    scenario: Scenario = field(default_factory=Scenario)
    stats: dict[str, int] = field(default_factory=lambda: {"post_ok": 0, "post_err": 0, "poll_ok": 0, "poll_err": 0})
    last_error: str = ""

    def __post_init__(self) -> None:
        self.http = requests.Session()
        self.http.headers["X-Device-Key"] = self.key
        self.temperature = self.climate.get("temp", 25.0)
        self.humidity = self.climate.get("humidity", 65.0)
        self.soil = int(self.climate.get("soil", 1500))
        self.tds = self.climate.get("tds", 500.0)

    # ------------------------------------------------------------ helpers
    def uptime(self) -> float:
        return time.monotonic() - self.boot

    def has(self, actuator: str) -> bool:
        return actuator in self.actuators

    def set_led(self, on: bool) -> None:
        self.led = on and self.has("led")

    def set_fan(self, on: bool) -> None:
        self.fan = on and self.has("fan")

    # ------------------------------------------------------------ environment
    def step_environment(self) -> None:
        now = time.monotonic()
        hour = time.localtime().tm_hour + time.localtime().tm_min / 60
        phase = math.cos((hour - 14) / 24 * 2 * math.pi)
        base_temp = self.climate.get("temp", 25.0) + self.climate.get("temp_amp", 3.0) * phase
        # 風扇：開啟後逐漸降溫，最多 2.5°C；關閉後效果逐漸消失
        fan_goal = 2.5 if self.fan else 0.0
        self.fan_effect += (fan_goal - self.fan_effect) * 0.08
        target = base_temp - self.fan_effect
        sc = self.scenario
        if sc.heat_target is not None:
            ratio = min(1.0, (now - sc.heat_start) / max(1.0, sc.heat_seconds))
            target = sc.heat_from + (sc.heat_target - sc.heat_from) * ratio - self.fan_effect * 0.5
            self.temperature = target + self.rng.gauss(0, 0.08)
        else:
            self.temperature += (target - self.temperature) * 0.15 + self.rng.gauss(0, 0.08)

        base_h = self.climate.get("humidity", 65.0) - 6 * phase
        if sc.humid_target is not None:
            ratio = min(1.0, (now - sc.humid_start) / max(1.0, sc.humid_seconds))
            self.humidity = sc.humid_from + (sc.humid_target - sc.humid_from) * ratio + self.rng.gauss(0, 0.3)
        else:
            self.humidity += (base_h - self.humidity) * 0.1 + self.rng.gauss(0, 0.3)
        self.humidity = max(5.0, min(99.0, self.humidity))

        daylight = math.sin((hour - 6) / 12 * math.pi) if 6 <= hour <= 18 else 0.0
        self.light = int(max(0, min(4095, 150 + 2600 * daylight + (900 if self.led else 0) + self.rng.gauss(0, 40))))

        self.soil -= 40 if sc.drying else 1
        if self.pump:
            self.soil += 180
        self.soil = int(max(0, min(4095, self.soil + self.rng.gauss(0, 6))))
        if self.climate.get("tds"):
            self.tds += (self.climate["tds"] - self.tds) * 0.05 + self.rng.gauss(0, 3)

    def sensor_valid(self) -> bool:
        return time.monotonic() >= self.scenario.fault_until

    # ------------------------------------------------------------ firmware logic
    def start_pump(self) -> None:
        if not self.has("pump") or self.pump or self.pump_cycles >= self.settings.max_cycles:
            return
        if self.uptime() < PUMP_STARTUP_DELAY:
            return
        if self.pump_has_stopped and (time.monotonic() - self.pump_stop) * 1000 < self.settings.pump_cooldown_ms:
            return
        self.pump = True
        self.pump_start = time.monotonic()
        self.pump_cycles += 1
        self.dry_count = 0
        log(f"{self.id}: 💦 水泵啟動（第 {self.pump_cycles} 次）")

    def update_pump_timer(self) -> None:
        if self.pump and (time.monotonic() - self.pump_start) * 1000 >= self.settings.pump_duration_ms:
            self.pump = False
            self.pump_stop = time.monotonic()
            self.pump_has_stopped = True

    def control_auto(self) -> None:
        if not self.led and self.light < self.settings.light_on:
            self.set_led(True)
        elif self.led and self.light > self.settings.light_off:
            self.set_led(False)
        valid = self.sensor_valid()
        if not valid:
            self.set_fan(False)
        elif not self.fan and self.temperature >= self.settings.fan_on:
            self.set_fan(True)
        elif self.fan and self.temperature <= self.settings.fan_off:
            self.set_fan(False)
        if self.pump:
            return
        cooling = self.pump_has_stopped and (time.monotonic() - self.pump_stop) * 1000 < self.settings.pump_cooldown_ms
        if (not valid or self.uptime() < PUMP_STARTUP_DELAY or self.pump_cycles >= self.settings.max_cycles
                or cooling):
            self.dry_count = 0
            return
        self.dry_count = self.dry_count + 1 if self.soil < self.settings.soil_dry else 0
        if self.dry_count >= DRY_CONFIRM_COUNT:
            self.start_pump()

    def apply_manual(self) -> None:
        self.set_led(self.manual_led)
        self.set_fan(self.manual_fan)
        self.dry_count = 0

    def enforce_offline_fallback(self) -> None:
        if self.manual and time.monotonic() - self.last_control_ok >= CONTROL_TIMEOUT:
            self.manual = False
            self.dry_count = 0
            self.set_led(False)
            self.set_fan(False)
            log(f"{self.id}: CONTROL OFFLINE → 退回 AUTO")

    # ------------------------------------------------------------ network
    def offline(self) -> bool:
        return time.monotonic() < self.scenario.offline_until

    def poll_control(self) -> None:
        if self.pump or self.offline():
            return
        try:
            r = self.http.get(f"{self.server}/api/v1/node/{self.id}/control", timeout=2)
        except requests.RequestException as error:
            self.stats["poll_err"] += 1
            self.last_error = f"poll: {error.__class__.__name__}"
            return
        if r.status_code != 200:
            self.stats["poll_err"] += 1
            self.last_error = f"poll HTTP {r.status_code}"
            return
        self.apply_control_csv(r.text)

    def apply_control_csv(self, text: str) -> None:
        """套用 12 欄控制 CSV（與韌體相同的驗證與切換規則）。"""
        parts = text.strip().split(",")
        try:
            mode, led, fan, req = parts[0], int(parts[1]), int(parts[2]), int(parts[3])
            incoming = AutoSettings(int(parts[4]), int(parts[5]), float(parts[6]), float(parts[7]), int(parts[8]),
                                    int(parts[9]), int(parts[10]), int(parts[11]))
        except (IndexError, ValueError):
            self.last_error = "invalid CSV"
            return
        if len(parts) != 12 or not incoming.valid() or mode not in ("AUTO", "MANUAL") or led not in (0, 1) \
                or fan not in (0, 1):
            self.last_error = "invalid control/settings"
            return
        self.stats["poll_ok"] += 1
        self.settings = incoming
        self.last_control_ok = time.monotonic()
        incoming_manual = mode == "MANUAL"
        if incoming_manual != self.manual:
            self.manual = incoming_manual
            self.dry_count = 0
            self.set_led(False)
            self.set_fan(False)
            log(f"{self.id}: MODE → {mode}")
        self.manual_led, self.manual_fan = bool(led), bool(fan)
        if not self.pump_synced:
            self.last_pump_request = req
            self.pump_synced = True
        if self.manual:
            self.apply_manual()
            if req > self.last_pump_request:
                self.last_pump_request = req
                self.start_pump()
        else:
            self.last_pump_request = req

    def post_data(self) -> None:
        if self.pump or self.offline():
            return
        payload = self.build_payload()
        try:
            r = self.http.post(f"{self.server}/api/v1/node/{self.id}/telemetry", json=payload, timeout=2)
        except requests.RequestException as error:
            self.stats["post_err"] += 1
            self.last_error = f"post: {error.__class__.__name__}"
            return
        if r.status_code == 200:
            self.stats["post_ok"] += 1
        else:
            self.stats["post_err"] += 1
            self.last_error = f"post HTTP {r.status_code}"
            if r.status_code == 401 and self.stats["post_err"] == 1:
                log(f"{self.id}: ⚠️ 裝置金鑰被拒絕（401），請重新執行 seed_demo.py 或更新 sim_nodes.yaml")

    def build_payload(self) -> dict[str, Any]:
        valid = self.sensor_valid()
        return {
            "temperature": round(self.temperature, 2) if valid and "temperature" in self.sensors else None,
            "humidity": round(self.humidity, 2) if valid and "humidity" in self.sensors else None,
            "light_raw": self.light if "light" in self.sensors else None,
            "soil_raw": self.soil if "soil" in self.sensors else None,
            "tds_raw": int(self.tds * 2.4) if "tds" in self.sensors else None,
            "tds_voltage": round(self.tds / 500, 3) if "tds" in self.sensors else None,
            "tds_ppm": round(self.tds, 2) if "tds" in self.sensors else None,
            "led_state": self.led, "fan_state": self.fan, "pump_state": self.pump,
            "control_mode": "MANUAL" if self.manual else "AUTO", "pump_cycles": self.pump_cycles,
            "fw": FIRMWARE_VERSION, "uptime_s": int(self.uptime()),
            "rssi": max(-127, min(0, int(-55 + self.rng.gauss(0, 4)))),
        }

    # ------------------------------------------------------------ main loop
    def run(self, stop: threading.Event) -> None:
        last_sensor = last_control = 0.0
        # 錯開各節點的起始時間
        stop.wait(self.rng.uniform(0, 1.0))
        while not stop.is_set():
            self.update_pump_timer()
            self.enforce_offline_fallback()
            now = time.monotonic()
            if now - last_control >= CONTROL_INTERVAL:
                last_control = now
                self.poll_control()
                self.update_pump_timer()
            if now - last_sensor >= SENSOR_INTERVAL:
                last_sensor = now
                self.step_environment()
                if self.manual:
                    self.apply_manual()
                else:
                    self.control_auto()
                self.post_data()
            stop.wait(0.1)

    def status_line(self) -> str:
        sc = self.scenario
        flags = []
        if sc.heat_target is not None:
            flags.append(f"heat→{sc.heat_target:g}")
        if sc.humid_target is not None:
            flags.append(f"humid→{sc.humid_target:g}")
        if sc.drying:
            flags.append("dry")
        if self.offline():
            flags.append(f"offline {int(sc.offline_until - time.monotonic())}s")
        if not self.sensor_valid():
            flags.append("fault")
        return (f"{self.id:<10} {'MANUAL' if self.manual else 'AUTO  '} T={self.temperature:5.1f} "
                f"H={self.humidity:4.1f} L={self.light:4d} S={self.soil:4d} "
                f"LED={int(self.led)} FAN={int(self.fan)} PUMP={int(self.pump)} cyc={self.pump_cycles} "
                f"ok={self.stats['post_ok']} err={self.stats['post_err'] + self.stats['poll_err']} "
                f"{' '.join(flags)} {self.last_error if self.stats['post_err'] else ''}")


# ---------------------------------------------------------------- commands

def handle_command(line: str, nodes: dict[str, Node]) -> bool:
    """回傳 False 表示要結束。"""
    try:
        args = shlex.split(line)
    except ValueError:
        log("指令格式錯誤")
        return True
    if not args:
        return True
    cmd, rest = args[0].lower(), args[1:]

    def target(name: str) -> list[Node]:
        if name == "all":
            return list(nodes.values())
        if name not in nodes:
            log(f"找不到節點 {name}（可用：{', '.join(nodes)}）")
            return []
        return [nodes[name]]

    now = time.monotonic()
    try:
        if cmd in ("quit", "exit", "q"):
            return False
        if cmd == "help":
            print(__doc__.split("互動指令：")[1])
        elif cmd == "status":
            for node in nodes.values():
                print("  " + node.status_line())
        elif cmd == "heat":
            for n in target(rest[0]):
                n.scenario.heat_target = float(rest[1])
                n.scenario.heat_seconds = float(rest[2]) if len(rest) > 2 else 120.0
                n.scenario.heat_start = now
                n.scenario.heat_from = n.temperature
                log(f"{n.id}: 🔥 {n.scenario.heat_seconds:g} 秒內升溫到 {n.scenario.heat_target:g}°C")
        elif cmd == "cool":
            for n in target(rest[0]):
                n.scenario.heat_target = None
                log(f"{n.id}: 溫度回到正常變化")
        elif cmd == "humid":
            for n in target(rest[0]):
                n.scenario.humid_target = float(rest[1])
                n.scenario.humid_seconds = float(rest[2]) if len(rest) > 2 else 120.0
                n.scenario.humid_start = now
                n.scenario.humid_from = n.humidity
                log(f"{n.id}: 濕度移動到 {n.scenario.humid_target:g}%")
        elif cmd == "dry":
            for n in target(rest[0]):
                n.scenario.drying = True
                log(f"{n.id}: 🏜️ 土壤持續變乾")
        elif cmd == "offline":
            for n in target(rest[0]):
                n.scenario.offline_until = now + float(rest[1])
                log(f"{n.id}: 📴 停止回報 {float(rest[1]):g} 秒")
        elif cmd == "fault":
            for n in target(rest[0]):
                n.scenario.fault_until = now + float(rest[1])
                log(f"{n.id}: ⚠️ 溫濕度感測器故障 {float(rest[1]):g} 秒")
        elif cmd == "reset":
            for n in target(rest[0] if rest else "all"):
                n.scenario = Scenario()
                n.soil = int(n.climate.get("soil", 1500))
                log(f"{n.id}: 已清除所有情境")
        else:
            log(f"未知指令：{cmd}（輸入 help 查看說明）")
    except (IndexError, ValueError):
        log("參數錯誤，輸入 help 查看說明")
    return True


# ---------------------------------------------------------------- stress test

def setup_stress(server: str, count: int, password: str) -> tuple[requests.Session, list[dict[str, Any]]]:
    admin = requests.Session()
    r = admin.post(f"{server}/api/v1/auth/login", json={"username": "admin", "password": password}, timeout=5)
    r.raise_for_status()
    gh = admin.post(f"{server}/api/v1/greenhouses", json={"id": "stress", "name": "壓力測試溫室"}, timeout=5)
    if gh.status_code not in (201, 409):
        gh.raise_for_status()
    nodes = []
    for i in range(1, count + 1):
        device_id = f"stress-{i:02d}"
        admin.delete(f"{server}/api/v1/devices/{device_id}", timeout=5)
        r = admin.post(f"{server}/api/v1/devices", json={
            "id": device_id, "greenhouse_id": "stress", "name": f"壓測節點 {i}", "is_simulated": True,
        }, timeout=5)
        r.raise_for_status()
        nodes.append({"id": device_id, "key": r.json()["data"]["api_key"], "name": device_id,
                      "sensors": ["temperature", "humidity", "light", "soil", "tds"], "actuators": ["led", "fan", "pump"],
                      "climate": {"temp": 24 + i % 5, "temp_amp": 3, "humidity": 65, "soil": 1500, "tds": 500}})
    return admin, nodes


def teardown_stress(server: str, admin: requests.Session, nodes: list[dict[str, Any]]) -> None:
    for node in nodes:
        admin.delete(f"{server}/api/v1/devices/{node['id']}", timeout=5)
    admin.delete(f"{server}/api/v1/greenhouses/stress", timeout=5)


def measure_overview(server: str, admin: requests.Session, samples: int = 20) -> None:
    times = []
    for _ in range(samples):
        t0 = time.perf_counter()
        admin.get(f"{server}/api/v1/overview", timeout=5).raise_for_status()
        times.append((time.perf_counter() - t0) * 1000)
        time.sleep(0.2)
    times.sort()
    log(f"/api/v1/overview 回應時間：中位數 {times[len(times) // 2]:.0f} ms、最大 {times[-1]:.0f} ms")


# ---------------------------------------------------------------- main

def main() -> None:
    parser = argparse.ArgumentParser(description="FernGuard Pro ESP32 模擬器",
                                     formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--server", help="覆寫設定檔中的伺服器網址")
    parser.add_argument("--standby", action="store_true", help="同時模擬實體節點（ESP32 故障時備援）")
    parser.add_argument("--only", help="只模擬這些節點（逗號分隔）")
    parser.add_argument("--run", help="啟動後自動執行的指令，多個用 ; 分隔")
    parser.add_argument("--duration", type=float, default=0, help="執行秒數後自動結束（0 = 不限）")
    parser.add_argument("--stress", type=int, default=0, help="建立 N 個壓測節點（需要 --admin-password）")
    parser.add_argument("--admin-password", default="fernguard")
    parser.add_argument("--keep", action="store_true", help="壓測結束後保留壓測節點")
    args = parser.parse_args()

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    stress_admin: Optional[requests.Session] = None
    stress_nodes: list[dict[str, Any]] = []
    if args.stress:
        server = (args.server or "http://127.0.0.1:5001").rstrip("/")
        stress_admin, stress_nodes = setup_stress(server, args.stress, args.admin_password)
        node_defs = stress_nodes
    else:
        if not args.config.exists():
            sys.exit(f"找不到 {args.config}，請先執行：python server/scripts/seed_demo.py")
        config = yaml.safe_load(args.config.read_text(encoding="utf-8"))
        server = (args.server or config["server"]).rstrip("/")
        node_defs = list(config.get("nodes", []))
        if args.standby:
            node_defs += config.get("standby_nodes", [])
        if args.only:
            wanted = set(args.only.split(","))
            node_defs = [n for n in node_defs if n["id"] in wanted]
    if not node_defs:
        sys.exit("沒有可模擬的節點")

    nodes = {d["id"]: Node(id=d["id"], key=d["key"], name=d.get("name", d["id"]), sensors=d["sensors"],
                           actuators=d["actuators"], climate=d["climate"], server=server) for d in node_defs}
    stop = threading.Event()
    threads = [threading.Thread(target=n.run, args=(stop,), daemon=True, name=n.id) for n in nodes.values()]
    for t in threads:
        t.start()
    log(f"已啟動 {len(nodes)} 個模擬節點 → {server}：{', '.join(nodes)}")
    log("輸入 help 查看指令")

    if args.run:
        for command in args.run.split(";"):
            handle_command(command.strip(), nodes)

    deadline = time.monotonic() + args.duration if args.duration else None
    try:
        if deadline is not None or not sys.stdin.isatty():
            # 非互動模式（背景執行或指定時間）：等待結束
            while deadline is None or time.monotonic() < deadline:
                time.sleep(1)
        else:
            while True:
                try:
                    line = input("sim> ")
                except EOFError:
                    # stdin 已關閉（例如背景執行；Windows 的 NUL 也會被判定為 tty）：持續模擬直到 Ctrl+C
                    log("stdin 已關閉，持續模擬中（Ctrl+C 結束）")
                    while True:
                        time.sleep(1)
                if not handle_command(line, nodes):
                    break
    except KeyboardInterrupt:
        pass
    finally:
        if stress_admin:
            measure_overview(server, stress_admin)
        stop.set()
        for t in threads:
            t.join(timeout=3)
        total_ok = sum(n.stats["post_ok"] for n in nodes.values())
        total_err = sum(n.stats["post_err"] + n.stats["poll_err"] for n in nodes.values())
        log(f"結束：成功上傳 {total_ok} 筆，錯誤 {total_err} 次")
        if stress_admin and not args.keep:
            teardown_stress(server, stress_admin, stress_nodes)
            log("已刪除壓測節點")


if __name__ == "__main__":
    main()
