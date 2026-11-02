from flask import Flask, request, jsonify, render_template
from datetime import datetime, timezone
import socket

app = Flask(__name__)
latest_data = None

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/sensor', methods=['POST'])
def receive_sensor():
    global latest_data
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or 'temperature' not in data or 'humidity' not in data:
        return jsonify(error='Missing temperature or humidity'), 400
    try:
        temp = float(data['temperature'])
        humi = float(data['humidity'])
    except (TypeError, ValueError):
        return jsonify(error='Invalid sensor values'), 400
    if not (-40 <= temp <= 80 and 0 <= humi <= 100):
        return jsonify(error='Out-of-range sensor values'), 400
    latest_data = {
        'temperature': temp,
        'humidity': humi,
        'updated_at': datetime.now(timezone.utc).isoformat()
    }
    print('ESP32 data:', latest_data, flush=True)
    return jsonify(status='ok')

@app.route('/data', methods=['GET'])
def get_data():
    if latest_data is None:
        return jsonify(temperature=None, humidity=None, updated_at=None)
    return jsonify(latest_data)

def get_local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()

if __name__ == '__main__':
    ip = get_local_ip()
    print('\n========== PlantLab Server ==========', flush=True)
    print('本機網頁：http://127.0.0.1:5001', flush=True)
    print(f'區域網頁：http://{ip}:5001', flush=True)
    print(f'ESP32 POST：http://{ip}:5001/sensor', flush=True)
    print('=====================================\n', flush=True)
    app.run(host='0.0.0.0', port=5001)
