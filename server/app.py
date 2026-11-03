"""FernGuard Pro - AUTO / MANUAL mode. Compatible with older Flask versions."""
from datetime import datetime, timezone
from threading import Lock
from math import isfinite
from flask import Flask, request, jsonify, render_template

app = Flask(__name__)
lock = Lock()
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

@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")

@app.route("/sensor", methods=["POST"])
def receive_sensor():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(status="error", message="JSON object required"), 400
    updates = {}
    for key in NUMBERS:
        if key in payload:
            value = payload[key]
            if value is not None and (type(value) not in (int, float) or not isfinite(value)):
                return jsonify(status="error", message="Bad numeric: " + key), 400
            updates[key] = value
    for key in BOOLEANS:
        if key in payload:
            if type(payload[key]) is not bool:
                return jsonify(status="error", message="Bad boolean: " + key), 400
            updates[key] = payload[key]
    if "control_mode" in payload:
        if payload["control_mode"] not in ("AUTO", "MANUAL"):
            return jsonify(status="error", message="Bad control_mode"), 400
        updates["control_mode"] = payload["control_mode"]
    if not updates:
        return jsonify(status="error", message="No recognized fields"), 400
    updates["last_update"] = datetime.now().astimezone().isoformat(timespec="seconds")
    with lock:
        sensor_data.update(updates)
    return jsonify(status="ok")

@app.route("/data", methods=["GET"])
def get_data():
    with lock:
        return jsonify(sensor_data.copy())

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
        if not fresh_data() and (next_mode == "MANUAL"):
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
    # Used only by ESP32: simple compact wire format without ArduinoJson dependency.
    with lock:
        s = "{},{},{},{}\n".format(
            control["mode"], int(control["led"]), int(control["fan"]),
            control["pump_request_id"])
    return app.response_class(s, mimetype="text/plain")

if __name__ == "__main__":
    print("FernGuard Pro: http://127.0.0.1:5001")
    print("ESP32 POST: http://<Mac-IP>:5001/sensor")
    app.run(host="0.0.0.0", port=5001, debug=False)
