from datetime import datetime
from threading import Lock
from flask import Flask, request, jsonify, render_template

app = Flask(__name__)
data_lock = Lock()

# Current sensor and actuator data in RAM; resets when server restarts.
sensor_data = {
    "temperature": None,
    "humidity": None,
    "light_raw": None,
    "soil_raw": None,
    "tds_raw": None,
    "tds_voltage": None,
    "tds_ppm": None,
    "led_state": None,
    "fan_state": None,
    "pump_state": None,
    "last_update": None,
}

NUMERIC_FIELDS = (
    "temperature", "humidity", "light_raw", "soil_raw",
    "tds_raw", "tds_voltage", "tds_ppm"
)
BOOL_FIELDS = ("led_state", "fan_state", "pump_state")


@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")


@app.route("/sensor", methods=["POST"])
def receive_sensor():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(status="error", message="Invalid JSON object"), 400

    updates = {}
    for key in NUMERIC_FIELDS:
        if key in data:
            value = data[key]
            # Python bool is a subclass of int, so exclude it explicitly.
            if value is not None and (type(value) not in (int, float) or
                                      not (-float('inf') < value < float('inf'))):
                return jsonify(status="error", message=f"Invalid numeric field: {key}"), 400
            updates[key] = value

    for key in BOOL_FIELDS:
        if key in data:
            if type(data[key]) is not bool:
                return jsonify(status="error", message=f"Invalid boolean field: {key}"), 400
            updates[key] = data[key]

    if not updates:
        return jsonify(status="error", message="No recognized fields"), 400

    # ISO-8601 timestamp with timezone, compatible with JS Date parsing.
    updates["last_update"] = datetime.now().astimezone().isoformat(timespec="seconds")

    with data_lock:
        sensor_data.update(updates)
        snapshot = sensor_data.copy()

    print("\n========== FernGuard Pro ==========")
    for key, value in snapshot.items():
        print(f"{key:>14}: {value}")
    print("===================================")
    return jsonify(status="ok"), 200


@app.route("/data", methods=["GET"])
def get_data():
    with data_lock:
        return jsonify(sensor_data.copy())


if __name__ == "__main__":
    print("========== FernGuard Pro ==========")
    print("Local: http://127.0.0.1:5001")
    print("ESP32 POST: http://<Mac-IP>:5001/sensor")
    print("===================================")
    app.run(host="0.0.0.0", port=5001, debug=False)
