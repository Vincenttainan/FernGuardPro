
from flask import Flask, request, jsonify, render_template
from datetime import datetime

app = Flask(__name__)

# 最新感測資料
sensor_data = {
    "temperature": None,
    "humidity": None,
    "light_raw": None,
    "soil_raw": None,
    "tds_raw": None,
    "tds_voltage": None,
    "tds_ppm": None,
    "last_update": None
}


# 網頁首頁
@app.route("/")
def index():
    return render_template("index.html")


# 接收 ESP32 資料
@app.route("/sensor", methods=["POST"])
def receive_sensor():
    global sensor_data

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"status": "error",
                        "message": "Invalid JSON"}), 400

    # 更新感測資料
    for key in [
        "temperature",
        "humidity",
        "light_raw",
        "soil_raw",
        "tds_raw",
        "tds_voltage",
        "tds_ppm"
        ]:
        if key in data:
            sensor_data[key] = data[key]

    sensor_data["last_update"] = datetime.now().isoformat(timespec="seconds")

    print("\n============ FernGuard Pro ============")
    print(f"Temperature : {sensor_data['temperature']} C")
    print(f"Humidity    : {sensor_data['humidity']} %")
    print(f"Light (raw) : {sensor_data['light_raw']}")
    print(f"Soil (raw)  : {sensor_data['soil_raw']}")
    print(f"TDS (raw)   : {sensor_data['tds_raw']}")
    print(f"TDS Voltage : {sensor_data['tds_voltage']} V")
    print(f"TDS (est.)  : {sensor_data['tds_ppm']} ppm")
    print("=======================================")

    return jsonify({"status": "ok"}), 200


# 提供最新資料給 HTML
@app.route("/data", methods=["GET"])
def get_data():
    return jsonify(sensor_data)


if __name__ == "__main__":
    print("============ FernGuard Pro ============")
    print("Local: http://127.0.0.1:5001")
    print("ESP32 POST: http://<Mac-IP>:5001/sensor")
    print("=======================================")

    app.run(host="0.0.0.0", port=5001, debug=False)
