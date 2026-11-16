"""接收 ESP32／模擬器上傳的資料：驗證 → 更新最新值 → 降頻寫歷史 → 告警評估。"""
from __future__ import annotations

import math
import threading
from typing import Any, Optional

from sqlalchemy.orm import Session

from ..config import Config
from ..domain.validation import validate_telemetry
from ..models import Device, DeviceLatest
from ..notifiers.base import Notification
from ..repositories import readings as reading_repo
from .alert_engine import engine as alert_engine

HISTORY_COLUMNS = (
    "temperature", "humidity", "light_raw", "soil_raw", "tds_raw", "tds_voltage", "tds_ppm",
    "led_state", "fan_state", "pump_state", "control_mode", "pump_cycles",
)
METRIC_COLUMNS = ("temperature", "humidity", "light_raw", "soil_raw", "tds_ppm")

_last_saved: dict[str, int] = {}
_last_saved_lock = threading.Lock()


def reset_history_cache() -> None:
    with _last_saved_lock:
        _last_saved.clear()


def _has_metric(values: dict[str, Any]) -> bool:
    return any(
        isinstance(values.get(k), (int, float)) and not isinstance(values.get(k), bool) and math.isfinite(values[k])
        for k in METRIC_COLUMNS
    )


def _save_history_if_due(session: Session, device_id: str, values: dict[str, Any], now: int) -> bool:
    with _last_saved_lock:
        last = _last_saved.get(device_id)
    if last is None:
        last = reading_repo.last_reading_ts(session, device_id)
    if last is not None and now - last < Config.HISTORY_INTERVAL_SECONDS:
        return False
    if not _has_metric(values):
        return False
    reading_repo.add_reading(session, device_id, now, {k: values.get(k) for k in HISTORY_COLUMNS})
    with _last_saved_lock:
        _last_saved[device_id] = now
    return True


def ingest(session: Session, device: Device, raw: Any, *, now: int, remote_ip: Optional[str]) -> list[Notification]:
    data = validate_telemetry(raw)
    meta = data.pop("_meta")

    latest = device.latest
    if latest is None:
        latest = DeviceLatest(device_id=device.id, ts=now, payload={})
        device.latest = latest
    payload = {**(latest.payload or {}), **data}
    latest.payload = payload  # 指派新 dict，讓 SQLAlchemy 偵測到 JSON 變更
    latest.ts = now

    device.last_seen_at = now
    device.last_ip = remote_ip
    if "fw" in meta:
        device.firmware_version = meta["fw"]
    if "rssi" in meta:
        device.last_rssi = meta["rssi"]
    if "uptime_s" in meta:
        device.uptime_s = meta["uptime_s"]

    _save_history_if_due(session, device.id, payload, now)
    return alert_engine.evaluate_telemetry(session, device, payload, now)
