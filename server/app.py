"""FernGuard Pro: AUTO/MANUAL control and independent alert/control settings.
Compatible with Flask 1.x/2.x using @app.route.
Local LAN demo only: no authentication; do not expose to the internet.
"""
import json
import math
import os
import sqlite3
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from threading import Lock

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)
lock = Lock()
SETTINGS_PATH = Path(__file__).resolve().parent / "settings.json"
DATABASE_PATH = Path(__file__).resolve().parent / "fernguard.db"
HISTORY_INTERVAL = 30  # 每 30 秒保存一筆；即時 /data 仍每次 POST 更新
RETENTION_DAYS = 7  # 資料庫只保留最近七天
last_history_save = None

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


# ==================== SQLite 歷史資料庫 ====================

def connect_db():
    """每次操作獨立連線，避免跨執行緒重複使用連線。"""
    conn = sqlite3.connect(str(DATABASE_PATH), timeout=5)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """建立資料表；資料庫已存在時不會刪除舊資料。"""
    conn = connect_db()
    try:
        with conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS sensor_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    temperature REAL NOT NULL,
                    humidity REAL NOT NULL,
                    light_raw INTEGER NOT NULL,
                    soil_raw INTEGER NOT NULL,
                    tds_raw INTEGER,
                    tds_voltage REAL,
                    tds_ppm REAL,
                    control_mode TEXT,
                    led_state INTEGER,
                    fan_state INTEGER,
                    pump_state INTEGER,
                    pump_cycles INTEGER
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_sensor_history_timestamp
                ON sensor_history(timestamp)
            """)
            purge_old_history(conn)
    finally:
        conn.close()



def purge_old_history(conn):
    """刪除超過 7 天的紀錄。支援既有帶時區的 ISO 時間格式。"""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)).timestamp()
    conn.execute(
        "DELETE FROM sensor_history WHERE CAST(strftime('%s', timestamp) AS INTEGER) < ?",
        (int(cutoff),)
    )


def save_history_if_due(snapshot):
    """呼叫端需持有 lock；只儲存完整的感測資料。"""
    global last_history_save

    now = time.monotonic()
    if last_history_save is not None and now - last_history_save < HISTORY_INTERVAL:
        return

    required = ("temperature", "humidity", "light_raw", "soil_raw")
    if not all(type(snapshot.get(k)) in (int, float) and
               math.isfinite(snapshot[k]) for k in required):
        return

    fields = (
        "timestamp", "temperature", "humidity", "light_raw", "soil_raw",
        "tds_raw", "tds_voltage", "tds_ppm", "control_mode",
        "led_state", "fan_state", "pump_state", "pump_cycles"
    )
    values = [snapshot["last_update"]] + [snapshot.get(k) for k in fields[1:]]
    for i in (10, 11, 12):  # 將布林狀態儲存成 SQLite 整數
        values[i] = None if values[i] is None else int(values[i])

    conn = connect_db()
    try:
        with conn:
            purge_old_history(conn)
            conn.execute(
                "INSERT INTO sensor_history ({}) VALUES ({})".format(
                    ", ".join(fields), ", ".join("?" for _ in fields)
                ),
                values
            )
        last_history_save = now  # 確定成功寫入才更新時間
    finally:
        conn.close()


@app.route("/history", methods=["GET"])
def get_history():
    """回傳最近 N 筆歷史紀錄，時間由舊到新。"""
    try:
        limit = int(request.args.get("limit", "100"))
    except (TypeError, ValueError):
        return jsonify(error="limit must be an integer"), 400
    if not 1 <= limit <= 1000:
        return jsonify(error="limit must be between 1 and 1000"), 400

    try:
        conn = connect_db()
        try:
            rows = conn.execute("""
                SELECT * FROM sensor_history
                WHERE CAST(strftime('%s', timestamp) AS INTEGER) >= ?
                ORDER BY id DESC LIMIT ?
            """, (int((datetime.now(timezone.utc) - timedelta(days=7)).timestamp()), limit)).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        app.logger.exception("Could not read sensor history")
        return jsonify(error="History database unavailable"), 500

    return jsonify([dict(row) for row in reversed(rows)])


# ==================== 歷史圖表 API（最多 7 天） ====================

HISTORY_METRICS = {
    "temperature": "temperature",
    "humidity": "humidity",
    "light_raw": "light_raw",
    "soil_raw": "soil_raw",
    "tds_ppm": "tds_ppm",
}

@app.route("/history/chart", methods=["GET"])
def history_chart():
    """回傳所選期間的圖表點，以及原始紀錄的 min/max/avg 統計。"""
    metric = request.args.get("metric", "temperature")
    if metric not in HISTORY_METRICS:
        return jsonify(error="Unsupported metric"), 400
    try:
        hours = int(request.args.get("hours", "24"))
    except (ValueError, TypeError):
        return jsonify(error="Invalid hours"), 400
    if hours not in (1, 24, 168):
        return jsonify(error="Choose 1, 24 or 168 hours"), 400

    # 欄位名來自固定白名單，所有數值仍用 SQL 參數。
    column = HISTORY_METRICS[metric]
    cutoff = int((datetime.now(timezone.utc) - timedelta(hours=hours)).timestamp())
    # 約 180 個分時點，確保七天圖表不會傳回數萬筆資料。
    bucket_seconds = max(30, (hours * 3600 + 179) // 180)
    condition = (
        "CAST(strftime('%s', timestamp) AS INTEGER) >= ? "
        "AND CAST(strftime('%s', timestamp) AS INTEGER) <= ? "
        "AND " + column + " IS NOT NULL"
    )
    now_epoch = int(datetime.now(timezone.utc).timestamp())
    try:
        conn = connect_db()
        try:
            summary = conn.execute(
                "SELECT MIN(" + column + ") AS minimum, MAX(" + column + ") AS maximum, "
                "AVG(" + column + ") AS average, COUNT(*) AS count "
                "FROM sensor_history WHERE " + condition,
                (cutoff, now_epoch)
            ).fetchone()
            rows = conn.execute(
                "SELECT (CAST(strftime('%s', timestamp) AS INTEGER) / ?) * ? AS bucket, "
                "AVG(" + column + ") AS value "
                "FROM sensor_history WHERE " + condition + " "
                "GROUP BY bucket ORDER BY bucket ASC",
                (bucket_seconds, bucket_seconds, cutoff, now_epoch)
            ).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        app.logger.exception("History chart query failed")
        return jsonify(error="History database unavailable"), 500

    return jsonify({
        "metric": metric, "hours": hours,
        "points": [{"timestamp": datetime.fromtimestamp(r["bucket"], timezone.utc).isoformat(),
                    "value": r["value"]} for r in rows],
        "stats": dict(summary),
        "sample_interval_seconds": HISTORY_INTERVAL,
        "retention_days": RETENTION_DAYS
    })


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
        try:
            save_history_if_due(sensor_data.copy())
        except sqlite3.Error:
            # 資料庫故障不影響即時監測及 ESP32 控制。
            app.logger.exception("Failed to save sensor history")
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


init_db()

if __name__ == "__main__":
    print("FernGuard Pro: http://127.0.0.1:5001")
    print("ESP32 POST: http://<Mac-IP>:5001/sensor")
    print("Settings persisted at:", SETTINGS_PATH)
    print("SQLite history at:", DATABASE_PATH)
    app.run(host="0.0.0.0", port=5001, debug=False)
