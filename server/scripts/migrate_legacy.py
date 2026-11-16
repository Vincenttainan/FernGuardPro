"""把舊版（單一裝置）資料匯入新資料庫。

匯入內容：
  - 舊 fernguard.db 的 sensor_history → sensor_readings（時間轉成 epoch 秒）
  - 舊 settings.json 的 control → 指定裝置的控制門檻
  - 舊 settings.json 的 alert → 裝置所屬溫室的告警規則（附加到現有規則後面）

用法（先啟用 .venv，在專案根目錄執行；目標裝置需已存在，可先跑 seed_demo.py）：
    python server/scripts/migrate_legacy.py --db server/fernguard.db --settings server/settings.json --device gh-a-01
    python server/scripts/migrate_legacy.py ... --dry-run      # 只顯示會匯入什麼
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVER_DIR))

from sqlalchemy import insert  # noqa: E402

from fernguard import clock  # noqa: E402
from fernguard.config import Config  # noqa: E402
from fernguard.domain.validation import validate_alert_rules, validate_control_settings  # noqa: E402
from fernguard.extensions import create_all, db_session, init_engine  # noqa: E402
from fernguard.models import AlertRule, SensorReading  # noqa: E402
from fernguard.repositories import devices as device_repo  # noqa: E402
from fernguard.services.control import ensure_settings  # noqa: E402

COLUMNS = ("temperature", "humidity", "light_raw", "soil_raw", "tds_raw", "tds_voltage", "tds_ppm",
           "control_mode", "led_state", "fan_state", "pump_state", "pump_cycles")

# 舊版警報門檻 → 新版規則（舊版是即時判斷，這裡給 60 秒持續時間避免抖動）
ALERT_MAP = {
    "temp_min": ("temperature", "lt", 1.0, "critical"),
    "temp_max": ("temperature", "gt", -1.0, "critical"),
    "humidity_min": ("humidity", "lt", 3.0, "warning"),
    "humidity_max": ("humidity", "gt", -3.0, "warning"),
    "light_min": ("light", "lt", 50.0, "warning"),
    "soil_min": ("soil", "lt", 50.0, "warning"),
}


def read_history(db_path: Path) -> list[dict]:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute("SELECT * FROM sensor_history ORDER BY id").fetchall()
    finally:
        conn.close()
    out = []
    for row in rows:
        try:
            ts = int(datetime.fromisoformat(row["timestamp"]).timestamp())
        except (TypeError, ValueError):
            continue
        item = {"ts": ts}
        for col in COLUMNS:
            value = row[col] if col in row.keys() else None
            if col in ("led_state", "fan_state", "pump_state") and value is not None:
                value = bool(value)
            item[col] = value
        out.append(item)
    return out


def convert_alerts(alert: dict) -> list[dict]:
    rules = []
    for key, (metric, operator, offset, severity) in ALERT_MAP.items():
        if key not in alert:
            continue
        threshold = float(alert[key])
        rules.append({"metric": metric, "operator": operator, "threshold": threshold,
                      "clear_threshold": threshold + offset, "duration_s": 60, "severity": severity, "enabled": True})
    return rules


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", type=Path, help="舊版 fernguard.db")
    parser.add_argument("--settings", type=Path, help="舊版 settings.json")
    parser.add_argument("--device", default=Config.LEGACY_DEVICE_ID, help="匯入到哪台裝置（預設 LEGACY_DEVICE_ID）")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if not args.db and not args.settings:
        parser.error("請至少指定 --db 或 --settings")

    init_engine(Config.SQLITE_PATH)
    create_all()
    now = clock.now()

    history = read_history(args.db) if args.db else []
    settings = json.loads(args.settings.read_text(encoding="utf-8")) if args.settings else {}
    control = validate_control_settings(settings["control"]) if "control" in settings else None
    rules = validate_alert_rules(convert_alerts(settings["alert"])) if "alert" in settings else []

    print(f"歷史資料：{len(history)} 筆")
    print(f"控制門檻：{control or '（無）'}")
    print(f"告警規則：{len(rules)} 條")
    if args.dry_run:
        print("（dry-run，未寫入）")
        return

    with db_session() as session:
        device = device_repo.get_device(session, args.device)
        if device is None:
            sys.exit(f"找不到裝置 {args.device}，請先執行 seed_demo.py 或在網站新增裝置")
        if history:
            session.execute(insert(SensorReading), [{"device_id": device.id, **h} for h in history])
        if control:
            target = ensure_settings(session, device, now)
            for key, value in control.items():
                setattr(target, key, value)
            target.updated_at = now
        for rule in rules:
            rule.pop("id", None)
            session.add(AlertRule(greenhouse_id=device.greenhouse_id, **rule))
        device_repo.add_audit(session, ts=now, actor="migrate", action="migrate.legacy", device_id=device.id,
                              detail={"history": len(history), "rules": len(rules)})
    print(f"✔ 已匯入到 {args.device}。告警規則已附加到溫室 {device.greenhouse_id}，"
          "若與現有規則重複，請到「設定 → 告警規則」整理。")


if __name__ == "__main__":
    main()
