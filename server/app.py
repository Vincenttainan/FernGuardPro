"""FernGuard Pro: AUTO/MANUAL control and independent alert/control settings.
Compatible with Flask 1.x/2.x using @app.route.
Local LAN demo only: no authentication; do not expose to the internet.
"""
import json
import math
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)
lock = Lock()
SETTINGS_PATH = Path(__file__).resolve().parent / "settings.json"

DEFAULT_CONTROL = {
    "light_on": 500, "light_off": 600,
    "fan_on": 30.0, "fan_off": 28.0,
    "soil_dry": 500, "pump_duration": 2,
    "pump_cooldown": 60, "pump_max_cycles": 3,
}
DEFAULT_ALERT = {
    "temp_min": 15.0, "temp_max": 35.0,
    "humidity_min": 30.0, "humidity_max": 85.0,
    "light_min": 300, "soil_min": 300,
}

CONTROL_LIMITS = {
    "light_on": (0, 4095), "light_off": (0, 4095),
    "fan_on": (-40, 80), "fan_off": (-40, 80),
    "soil_dry": (0, 4095),
    "pump_duration": (1, 2),  # HARD safety cap, seconds
    "pump_cooldown": (60, 3600),  # HARD safety minimum, seconds
    "pump_max_cycles": (1, 3),  # HARD safety cap per boot
}
ALERT_LIMITS = {
    "temp_min": (-40, 80), "temp_max": (-40, 80),
    "humidity_min": (0, 100), "humidity_max": (0, 100),
    "light_min": (0, 4095), "soil_min": (0, 4095),
}
INTEGER_FIELDS = {"light_on", "light_off", "soil_dry", "pump_duration", "pump_cooldown", "pump_max_cycles", "light_min", "soil_min"}


def validate_group(group, raw):
    limits = CONTROL_LIMITS if group == "control" else ALERT_LIMITS
    if not isinstance(raw, dict) or set(raw) != set(limits):
        raise ValueError("欄位不完整或包含未知欄位")
    values = {}
    for key, (low, high) in limits.items():
        value = raw[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise ValueError(key + " 必須是有效數字")
        if not low <= value <= high:
            raise ValueError("{} 必須在 {}～{} 之間".format(key, low, high))
        if key in INTEGER_FIELDS and int(value) != value:
            raise ValueError(key + " 必須是整數")
        values[key] = int(value) if key in INTEGER_FIELDS else float(value)
    if group == "control":
        if values["light_on"] >= values["light_off"]:
            raise ValueError("補光燈開啟門檻必須小於關閉門檻")
        if values["fan_off"] >= values["fan_on"]:
            raise ValueError("風扇關閉溫度必須小於啟動溫度")
    else:
        if values["temp_min"] >= values["temp_max"] or values["humidity_min"] >= values["humidity_max"]:
            raise ValueError("警報下限必須小於上限")
    return values


def persist_settings(next_settings):
    # Write and replace atomically so partial writes do not corrupt saved settings.
    temp_path = SETTINGS_PATH.with_name("settings.json.tmp")
    try:
        with open(temp_path, "w", encoding="utf-8") as fp:
            json.dump(next_settings, fp, ensure_ascii=False, indent=2)
            fp.flush()
            os.fsync(fp.fileno())
        os.replace(temp_path, SETTINGS_PATH)
    finally:
        if temp_path.exists():
            temp_path.unlink()


def load_settings():
    defaults = {"control": DEFAULT_CONTROL.copy(), "alert": DEFAULT_ALERT.copy()}
    if not SETTINGS_PATH.exists():
        return defaults
    try:
        with open(SETTINGS_PATH, encoding="utf-8") as fp:
            raw = json.load(fp)
        return {group: validate_group(group, raw[group]) for group in defaults}
    except (OSError, ValueError, TypeError, KeyError) as error:
        print("Invalid settings.json; using defaults:", error)
        return defaults


settings = load_settings()
sensor_data = {
    "temperature": None, "humidity": None, "light_raw": None,
    "soil_raw": None, "tds_raw": None, "tds_voltage": None,
    "tds_ppm": None, "led_state": None, "fan_state": None,
    "pump_state": None, "pump_cycles": None,
    "control_mode": None, "last_update": None,
}
control = {"mode": "AUTO", "led": False, "fan": False, "pump_request_id": 0}
NUMBERS = ("temperature", "humidity", "light_raw", "soil_raw", "tds_raw", "tds_voltage", "tds_ppm", "pump_cycles")
BOOLEANS = ("led_state", "fan_state", "pump_state")


def fresh_data():
    stamp = sensor_data.get("last_update")
    if not stamp:
        return False
    try:
        return (datetime.now(timezone.utc) - datetime.fromisoformat(stamp)).total_seconds() < 15
    except (ValueError, TypeError):
        return False


def active_alerts(data, thresholds):
    if not fresh_data():
        return []
    rules = [
        ("temperature", "temp_min", "low", "空氣溫度過低", "°C"),
        ("temperature", "temp_max", "high", "空氣溫度過高", "°C"),
        ("humidity", "humidity_min", "low", "空氣濕度過低", "%"),
        ("humidity", "humidity_max", "high", "空氣濕度過高", "%"),
        ("light_raw", "light_min", "low", "光照不足", "ADC"),
        ("soil_raw", "soil_min", "low", "土壤過乾", "ADC"),
    ]
    result = []
    for field, limit, direction, label, unit in rules:
        value = data.get(field)
        if type(value) not in (int, float) or not math.isfinite(value):
            continue
        boundary = thresholds[limit]
        alarm = value < boundary if direction == "low" else value > boundary
        if alarm:
            result.append({"key": limit, "message": label, "value": value, "threshold": boundary, "unit": unit})
    return result


@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")


@app.route("/sensor", methods=["POST"])
def receive_sensor():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="JSON object required"), 400
    updates = {}
    for key in NUMBERS:
        if key in payload:
            value = payload[key]
            if value is not None and (type(value) not in (int, float) or not math.isfinite(value)):
                return jsonify(error="Bad numeric: " + key), 400
            updates[key] = value
    for key in BOOLEANS:
        if key in payload:
            if type(payload[key]) is not bool:
                return jsonify(error="Bad boolean: " + key), 400
            updates[key] = payload[key]
    if "control_mode" in payload:
        if payload["control_mode"] not in ("AUTO", "MANUAL"):
            return jsonify(error="Bad control_mode"), 400
        updates["control_mode"] = payload["control_mode"]
    if not updates:
        return jsonify(error="No recognized fields"), 400
    updates["last_update"] = datetime.now().astimezone().isoformat(timespec="seconds")
    with lock:
        sensor_data.update(updates)
    return jsonify(status="ok")


@app.route("/data", methods=["GET"])
def get_data():
    with lock:
        result = sensor_data.copy()
        result["alerts"] = active_alerts(result, settings["alert"])
        result["is_fresh"] = fresh_data()
    return jsonify(result)


@app.route("/settings", methods=["GET", "POST"])
def settings_api():
    if request.method == "GET":
        with lock:
            return jsonify({key: value.copy() for key, value in settings.items()})

    raw = request.get_json(silent=True)
    if not isinstance(raw, dict) or set(raw) != {"control", "alert"}:
        return jsonify(error="Provide complete control and alert objects"), 400
    try:
        candidate = {group: validate_group(group, raw[group]) for group in ("control", "alert")}
    except (ValueError, KeyError, TypeError) as error:
        return jsonify(error=str(error)), 400

    with lock:
        try:
            persist_settings(candidate)
        except OSError:
            return jsonify(error="Could not save settings"), 500
        settings.update(candidate)
        response = {key: value.copy() for key, value in settings.items()}
    return jsonify(response)


@app.route("/control", methods=["GET", "POST"])
def control_api():
    if request.method == "GET":
        with lock:
            return jsonify(dict(control))
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="JSON object required"), 400
    allowed = {"mode", "led", "fan", "pump"}
    if not body or set(body) - allowed:
        return jsonify(error="Invalid control fields"), 400
    if "mode" in body and body["mode"] not in ("AUTO", "MANUAL"):
        return jsonify(error="Mode must be AUTO or MANUAL"), 400
    for key in ("led", "fan", "pump"):
        if key in body and type(body[key]) is not bool:
            return jsonify(error=key + " must be boolean"), 400
    with lock:
        next_mode = body.get("mode", control["mode"])
        if not fresh_data() and next_mode == "MANUAL":
            return jsonify(error="ESP32 data stale: manual commands unavailable"), 409
        if any(key in body for key in ("led", "fan", "pump")) and next_mode != "MANUAL":
            return jsonify(error="Switch to MANUAL first"), 409
        control["mode"] = next_mode
        if "mode" in body and body["mode"] != "MANUAL":
            control["led"] = False
            control["fan"] = False
        for key in ("led", "fan"):
            if key in body:
                control[key] = body[key]
        if body.get("pump") is True:
            control["pump_request_id"] += 1
        return jsonify(dict(control))


@app.route("/device-control", methods=["GET"])
def device_control():
    # ESP32 protocol (CSV): MODE,LED,FAN,PUMP_ID,lightOn,lightOff,fanOn,fanOff,soilDry,pumpMs,cooldownMs,maxCycles
    with lock:
        p = settings["control"]
        parts = [
            control["mode"], int(control["led"]), int(control["fan"]),
            control["pump_request_id"], p["light_on"], p["light_off"],
            p["fan_on"], p["fan_off"], p["soil_dry"],
            p["pump_duration"] * 1000, p["pump_cooldown"] * 1000,
            p["pump_max_cycles"],
        ]
        wire = ",".join(str(x) for x in parts) + "\n"
    return app.response_class(wire, mimetype="text/plain")


if __name__ == "__main__":
    print("FernGuard Pro: http://127.0.0.1:5001")
    print("ESP32 POST: http://<Mac-IP>:5001/sensor")
    print("Settings persisted at:", SETTINGS_PATH)
    app.run(host="0.0.0.0", port=5001, debug=False)
