"""把 ORM 物件轉成 API 回應用的 dict。欄位定義需與 docs/api.md、web/src/api/types.ts 一致。"""
from __future__ import annotations

from typing import Any, Optional

from ..domain.limits import METRICS, SENSOR_FAULT_METRIC
from ..models import (
    AlertEvent,
    AlertRule,
    AuditLog,
    CropProfile,
    Device,
    DeviceControl,
    DeviceSettings,
    Greenhouse,
)
from .presence import age_seconds, presence

LATEST_FIELDS = (
    "temperature", "humidity", "light_raw", "soil_raw", "tds_raw", "tds_voltage", "tds_ppm",
    "led_state", "fan_state", "pump_state", "control_mode", "pump_cycles",
)


def latest_view(device: Device) -> Optional[dict[str, Any]]:
    if device.latest is None:
        return None
    payload = device.latest.payload or {}
    out = {key: payload.get(key) for key in LATEST_FIELDS}
    out["ts"] = device.latest.ts
    return out


def device_view(device: Device, now: int, active_alerts: int = 0) -> dict[str, Any]:
    return {
        "id": device.id,
        "greenhouse_id": device.greenhouse_id,
        "name": device.name,
        "zone": device.zone,
        "capabilities": device.capabilities,
        "is_simulated": device.is_simulated,
        "firmware_version": device.firmware_version,
        "presence": presence(device.last_seen_at, now),
        "last_seen_at": device.last_seen_at,
        "age_s": age_seconds(device.last_seen_at, now),
        "rssi": device.last_rssi,
        "ip": device.last_ip,
        "uptime_s": device.uptime_s,
        "latest": latest_view(device),
        "active_alerts": active_alerts,
    }


def profile_view(profile: Optional[CropProfile], full: bool = False) -> Optional[dict[str, Any]]:
    if profile is None:
        return None
    out: dict[str, Any] = {"id": profile.id, "name": profile.name, "description": profile.description}
    if full:
        out["control_defaults"] = profile.control_defaults
        out["alert_defaults"] = profile.alert_defaults
    return out


def greenhouse_view(greenhouse: Greenhouse) -> dict[str, Any]:
    return {
        "id": greenhouse.id,
        "name": greenhouse.name,
        "location": greenhouse.location,
        "crop_profile": profile_view(greenhouse.crop_profile),
        "device_ids": [d.id for d in greenhouse.devices],
    }


def control_view(control: DeviceControl, device: Device, now: int) -> dict[str, Any]:
    reported = (device.latest.payload or {}).get("control_mode") if device.latest else None
    return {
        "device_id": device.id,
        "mode": control.mode,
        "led": control.led,
        "fan": control.fan,
        "pump_request_id": control.pump_request_id,
        "updated_at": control.updated_at,
        "updated_by": control.updated_by,
        "reported_mode": reported,
        "presence": presence(device.last_seen_at, now),
        "actuators": device.capabilities.get("actuators", []),
    }


def settings_view(settings: DeviceSettings) -> dict[str, Any]:
    return {
        "light_on": settings.light_on,
        "light_off": settings.light_off,
        "fan_on": settings.fan_on,
        "fan_off": settings.fan_off,
        "soil_dry": settings.soil_dry,
        "pump_duration": settings.pump_duration,
        "pump_cooldown": settings.pump_cooldown,
        "pump_max_cycles": settings.pump_max_cycles,
    }


def rule_view(rule: AlertRule) -> dict[str, Any]:
    return {
        "id": rule.id,
        "greenhouse_id": rule.greenhouse_id,
        "device_id": rule.device_id,
        "metric": rule.metric,
        "operator": rule.operator,
        "threshold": rule.threshold,
        "clear_threshold": rule.clear_threshold,
        "duration_s": rule.duration_s,
        "severity": rule.severity,
        "enabled": rule.enabled,
    }


def metric_label(metric: str) -> tuple[str, str]:
    if metric == SENSOR_FAULT_METRIC:
        return "感測器異常", ""
    spec = METRICS.get(metric)
    return (spec.label, spec.unit) if spec else (metric, "")


def event_view(event: AlertEvent) -> dict[str, Any]:
    device = event.device
    label, unit = metric_label(event.metric)
    return {
        "id": event.id,
        "rule_id": event.rule_id,
        "device_id": event.device_id,
        "device_name": device.name if device else event.device_id,
        "greenhouse_id": device.greenhouse_id if device else None,
        "greenhouse_name": device.greenhouse.name if device and device.greenhouse else None,
        "metric": event.metric,
        "metric_label": label,
        "unit": unit,
        "operator": event.operator,
        "threshold": event.threshold,
        "severity": event.severity,
        "status": event.status,
        "started_at": event.started_at,
        "acknowledged_at": event.acknowledged_at,
        "acknowledged_by": event.acknowledged_by,
        "resolved_at": event.resolved_at,
        "peak_value": event.peak_value,
        "last_value": event.last_value,
        "message": event.message,
    }


def audit_view(entry: AuditLog) -> dict[str, Any]:
    return {
        "id": entry.id,
        "ts": entry.ts,
        "actor": entry.actor,
        "device_id": entry.device_id,
        "greenhouse_id": entry.greenhouse_id,
        "action": entry.action,
        "detail": entry.detail,
    }
