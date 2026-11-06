"""所有輸入驗證集中在這裡。驗證失敗一律拋出 ValidationError。

規則沿用舊版 app.py：bool 不能當數字、數字必須有限、整數欄位不可有小數。
"""
from __future__ import annotations

import math
import re
from typing import Any

from .errors import ValidationError
from .limits import (
    ACTUATORS,
    CONTROL_INTEGER_FIELDS,
    CONTROL_LIMITS,
    METRICS,
    SENSORS,
    TELEMETRY_BOOLEANS,
    TELEMETRY_INTEGERS,
    TELEMETRY_NUMBERS,
)

ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$")


def is_number(value: Any) -> bool:
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)


def require_object(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValidationError("需要 JSON 物件")
    return raw


# ---------------------------------------------------------------- telemetry

def validate_telemetry(raw: Any) -> dict[str, Any]:
    """驗證 ESP32 上傳的資料。與舊版 /sensor 相容：至少要有一個可辨識欄位，數值可為 null。"""
    payload = require_object(raw)
    updates: dict[str, Any] = {}
    for key in TELEMETRY_NUMBERS:
        if key in payload:
            value = payload[key]
            if value is not None and not is_number(value):
                raise ValidationError(f"Bad numeric: {key}")
            if value is not None and key in TELEMETRY_INTEGERS:
                value = int(round(value))
            updates[key] = value
    for key in TELEMETRY_BOOLEANS:
        if key in payload:
            if type(payload[key]) is not bool:
                raise ValidationError(f"Bad boolean: {key}")
            updates[key] = payload[key]
    if "control_mode" in payload:
        if payload["control_mode"] not in ("AUTO", "MANUAL"):
            raise ValidationError("Bad control_mode")
        updates["control_mode"] = payload["control_mode"]
    if not updates:
        raise ValidationError("No recognized fields")

    meta: dict[str, Any] = {}
    if "fw" in payload:
        if not isinstance(payload["fw"], str) or len(payload["fw"]) > 32:
            raise ValidationError("Bad fw")
        meta["fw"] = payload["fw"]
    if "uptime_s" in payload:
        if not is_number(payload["uptime_s"]) or payload["uptime_s"] < 0:
            raise ValidationError("Bad uptime_s")
        meta["uptime_s"] = int(payload["uptime_s"])
    if "rssi" in payload:
        if not is_number(payload["rssi"]) or not -127 <= payload["rssi"] <= 0:
            raise ValidationError("Bad rssi")
        meta["rssi"] = int(payload["rssi"])
    updates["_meta"] = meta
    return updates


# ---------------------------------------------------------------- control settings

def validate_control_settings(raw: Any) -> dict[str, float]:
    data = require_object(raw)
    if set(data) != set(CONTROL_LIMITS):
        raise ValidationError("欄位不完整或包含未知欄位")
    values: dict[str, float] = {}
    for key, (low, high) in CONTROL_LIMITS.items():
        value = data[key]
        if not is_number(value):
            raise ValidationError(f"{key} 必須是有效數字")
        if not low <= value <= high:
            raise ValidationError(f"{key} 必須在 {low}～{high} 之間")
        if key in CONTROL_INTEGER_FIELDS and int(value) != value:
            raise ValidationError(f"{key} 必須是整數")
        values[key] = int(value) if key in CONTROL_INTEGER_FIELDS else float(value)
    if values["light_on"] >= values["light_off"]:
        raise ValidationError("補光燈開啟門檻必須小於關閉門檻")
    if values["fan_off"] >= values["fan_on"]:
        raise ValidationError("風扇關閉溫度必須小於啟動溫度")
    return values


# ---------------------------------------------------------------- control command

def validate_control_command(raw: Any) -> dict[str, Any]:
    body = require_object(raw)
    allowed = {"mode", "led", "fan", "pump"}
    if not body or set(body) - allowed:
        raise ValidationError("Invalid control fields")
    if "mode" in body and body["mode"] not in ("AUTO", "MANUAL"):
        raise ValidationError("Mode must be AUTO or MANUAL")
    for key in ("led", "fan"):
        if key in body and type(body[key]) is not bool:
            raise ValidationError(f"{key} must be boolean")
    if "pump" in body:
        # "trigger" 為 v1 寫法；保留 true 以相容舊版前端
        if body["pump"] not in ("trigger", True):
            raise ValidationError('pump must be "trigger"')
        body = {**body, "pump": True}
    return body


# ---------------------------------------------------------------- alert rules

RULE_FIELDS = {"id", "greenhouse_id", "device_id", "metric", "operator", "threshold", "clear_threshold", "duration_s", "severity", "enabled"}


def validate_alert_rule(raw: Any, index: int = 0) -> dict[str, Any]:
    rule = require_object(raw)
    where = f"第 {index + 1} 條規則："
    unknown = set(rule) - RULE_FIELDS
    if unknown:
        raise ValidationError(where + "包含未知欄位 " + ", ".join(sorted(unknown)))
    metric = rule.get("metric")
    if metric not in METRICS:
        raise ValidationError(where + "metric 不正確")
    spec = METRICS[metric]
    operator = rule.get("operator")
    if metric == "offline":
        operator = "gt"
    if operator not in ("gt", "lt"):
        raise ValidationError(where + "operator 必須是 gt 或 lt")
    threshold = rule.get("threshold")
    if not is_number(threshold) or not spec.low <= threshold <= spec.high:
        raise ValidationError(f"{where}{spec.label}門檻必須在 {spec.low}～{spec.high} 之間")
    clear = rule.get("clear_threshold", threshold)
    if clear is None:
        clear = threshold
    if not is_number(clear) or not spec.low <= clear <= spec.high:
        raise ValidationError(where + "解除門檻超出範圍")
    if operator == "gt" and clear > threshold:
        raise ValidationError(where + "「高於」規則的解除門檻必須小於或等於觸發門檻")
    if operator == "lt" and clear < threshold:
        raise ValidationError(where + "「低於」規則的解除門檻必須大於或等於觸發門檻")
    duration = rule.get("duration_s", 0)
    if not is_number(duration) or int(duration) != duration or not 0 <= duration <= 3600:
        raise ValidationError(where + "持續時間必須是 0～3600 秒的整數")
    severity = rule.get("severity", "warning")
    if severity not in ("warning", "critical"):
        raise ValidationError(where + "severity 必須是 warning 或 critical")
    enabled = rule.get("enabled", True)
    if type(enabled) is not bool:
        raise ValidationError(where + "enabled 必須是布林值")
    device_id = rule.get("device_id")
    if device_id is not None and not isinstance(device_id, str):
        raise ValidationError(where + "device_id 格式錯誤")
    rule_id = rule.get("id")
    if rule_id is not None and (not is_number(rule_id) or int(rule_id) != rule_id):
        raise ValidationError(where + "id 格式錯誤")
    if metric == "offline":
        clear = threshold
    return {
        "id": int(rule_id) if rule_id is not None else None,
        "device_id": device_id,
        "metric": metric,
        "operator": operator,
        "threshold": float(threshold),
        "clear_threshold": float(clear),
        "duration_s": int(duration),
        "severity": severity,
        "enabled": enabled,
    }


def validate_alert_rules(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        raise ValidationError("rules 必須是陣列")
    if len(raw) > 100:
        raise ValidationError("規則數量過多")
    return [validate_alert_rule(item, i) for i, item in enumerate(raw)]


# ---------------------------------------------------------------- devices / greenhouses

def validate_id(value: Any, label: str) -> str:
    if not isinstance(value, str) or not ID_PATTERN.match(value):
        raise ValidationError(f"{label} 只能使用小寫英數字與連字號，長度 3～40")
    return value


def validate_text(value: Any, label: str, max_len: int, required: bool = True) -> str:
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value.strip()) or len(value) > max_len:
        raise ValidationError(f"{label} 必須是 1～{max_len} 字的文字")
    return value.strip()


def validate_capabilities(raw: Any) -> dict[str, list[str]]:
    if raw is None:
        return {"sensors": list(SENSORS), "actuators": list(ACTUATORS)}
    caps = require_object(raw)
    sensors = caps.get("sensors", [])
    actuators = caps.get("actuators", [])
    if not isinstance(sensors, list) or any(s not in SENSORS for s in sensors):
        raise ValidationError("capabilities.sensors 包含未知感測器")
    if not isinstance(actuators, list) or any(a not in ACTUATORS for a in actuators):
        raise ValidationError("capabilities.actuators 包含未知致動器")
    return {
        "sensors": [s for s in SENSORS if s in sensors],
        "actuators": [a for a in ACTUATORS if a in actuators],
    }


def validate_device_create(raw: Any) -> dict[str, Any]:
    body = require_object(raw)
    simulated = body.get("is_simulated", False)
    if type(simulated) is not bool:
        raise ValidationError("is_simulated 必須是布林值")
    return {
        "id": validate_id(body.get("id"), "裝置 ID"),
        "greenhouse_id": validate_id(body.get("greenhouse_id"), "溫室 ID"),
        "name": validate_text(body.get("name"), "名稱", 80),
        "zone": validate_text(body.get("zone"), "區域", 80, required=False),
        "capabilities": validate_capabilities(body.get("capabilities")),
        "is_simulated": simulated,
    }


def validate_device_update(raw: Any) -> dict[str, Any]:
    body = require_object(raw)
    allowed = {"name", "zone", "capabilities"}
    if not body or set(body) - allowed:
        raise ValidationError("只能修改 name、zone、capabilities")
    out: dict[str, Any] = {}
    if "name" in body:
        out["name"] = validate_text(body["name"], "名稱", 80)
    if "zone" in body:
        out["zone"] = validate_text(body["zone"], "區域", 80, required=False)
    if "capabilities" in body:
        out["capabilities"] = validate_capabilities(body["capabilities"])
    return out


def validate_greenhouse_create(raw: Any) -> dict[str, Any]:
    body = require_object(raw)
    return {
        "id": validate_id(body.get("id"), "溫室 ID"),
        "name": validate_text(body.get("name"), "名稱", 80),
        "location": validate_text(body.get("location"), "地點", 120, required=False),
    }


def validate_greenhouse_update(raw: Any) -> dict[str, Any]:
    body = require_object(raw)
    allowed = {"name", "location"}
    if not body or set(body) - allowed:
        raise ValidationError("只能修改 name、location")
    out: dict[str, Any] = {}
    if "name" in body:
        out["name"] = validate_text(body["name"], "名稱", 80)
    if "location" in body:
        out["location"] = validate_text(body["location"], "地點", 120, required=False)
    return out
