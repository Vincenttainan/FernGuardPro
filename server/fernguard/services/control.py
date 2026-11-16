"""模式切換、手動指令、pump_request_id，以及下發給 ESP32 的 CSV。"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..domain.errors import Conflict
from ..domain.limits import DEFAULT_CONTROL
from ..domain.validation import validate_control_command
from ..models import Device, DeviceControl, DeviceSettings
from ..repositories import devices as device_repo
from .presence import ONLINE, presence

ACTUATOR_LABELS = {"led": "補光 LED", "fan": "風扇", "pump": "水泵"}


def ensure_control(session: Session, device: Device, now: int) -> DeviceControl:
    control = device_repo.get_control(session, device.id)
    if control is None:
        control = DeviceControl(device_id=device.id, mode="AUTO", led=False, fan=False, pump_request_id=0,
                                updated_at=now, updated_by="system")
        session.add(control)
        session.flush()
    return control


def ensure_settings(session: Session, device: Device, now: int,
                    defaults: dict[str, Any] | None = None) -> DeviceSettings:
    settings = device_repo.get_settings(session, device.id)
    if settings is None:
        values = dict(defaults or DEFAULT_CONTROL)
        settings = DeviceSettings(device_id=device.id, updated_at=now, **values)
        session.add(settings)
        session.flush()
    return settings


def apply_command(session: Session, device: Device, raw: Any, *, actor: str, now: int) -> DeviceControl:
    """套用網頁指令。規則與舊版 /control 相同：
    - 資料不新鮮時不能切到（或維持在）MANUAL 下指令 → 409 DEVICE_STALE
    - 不在 MANUAL 時拒絕 LED／風扇／水泵 → 409 NOT_MANUAL
    - 裝置沒有該致動器 → 409 UNSUPPORTED
    """
    cmd = validate_control_command(raw)
    actuators = set(device.capabilities.get("actuators", []))
    control = ensure_control(session, device, now)

    for key in ("led", "fan", "pump"):
        if key in cmd and key not in actuators:
            raise Conflict(f"此裝置沒有{ACTUATOR_LABELS[key]}", code="UNSUPPORTED")
    if cmd.get("mode") == "MANUAL" and not actuators:
        raise Conflict("此裝置沒有可手動控制的設備", code="UNSUPPORTED")

    next_mode = cmd.get("mode", control.mode)
    if next_mode == "MANUAL" and presence(device.last_seen_at, now) != ONLINE:
        raise Conflict("ESP32 資料已過期，暫時無法使用手動控制", code="DEVICE_STALE")
    if any(k in cmd for k in ("led", "fan", "pump")) and next_mode != "MANUAL":
        raise Conflict("請先切換到 MANUAL 模式", code="NOT_MANUAL")

    control.mode = next_mode
    if "mode" in cmd and cmd["mode"] != "MANUAL":
        control.led = False
        control.fan = False
    for key in ("led", "fan"):
        if key in cmd:
            setattr(control, key, cmd[key])
    if cmd.get("pump") is True:
        control.pump_request_id += 1
    control.updated_at = now
    control.updated_by = actor

    device_repo.add_audit(session, ts=now, actor=actor, action="control.command", device_id=device.id,
                          greenhouse_id=device.greenhouse_id,
                          detail={k: ("trigger" if k == "pump" else v) for k, v in cmd.items()})
    return control


def render_csv(control: DeviceControl, settings: DeviceSettings) -> str:
    """ESP32 協定（12 欄，順序不可變）：
    MODE,LED,FAN,PUMP_ID,lightOn,lightOff,fanOn,fanOff,soilDry,pumpMs,cooldownMs,maxCycles
    """
    parts = [
        control.mode, int(control.led), int(control.fan), control.pump_request_id,
        settings.light_on, settings.light_off, float(settings.fan_on), float(settings.fan_off), settings.soil_dry,
        settings.pump_duration * 1000, settings.pump_cooldown * 1000, settings.pump_max_cycles,
    ]
    return ",".join(str(x) for x in parts) + "\n"
