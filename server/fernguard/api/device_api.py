"""裝置端 API（ESP32／模擬器使用），以 X-Device-Key 驗證。

POST /api/v1/node/<device_id>/telemetry   JSON，與舊版 /sensor 相同欄位
GET  /api/v1/node/<device_id>/control     12 欄 CSV，與舊版 /device-control 相同格式
"""
from __future__ import annotations

from flask import Blueprint, Response, jsonify, request

from .. import clock
from ..domain.errors import ValidationError
from ..extensions import db
from ..services import control as control_service
from ..services import plant_health
from ..services import telemetry as telemetry_service
from ..services.devices import authenticate_device
from ..services.notify import notifications
from .common import ok

bp = Blueprint("device_api", __name__, url_prefix="/api/v1/node")


def _device(device_id: str):
    return authenticate_device(db(), device_id, request.headers.get("X-Device-Key"))


@bp.post("/<device_id>/telemetry")
def telemetry(device_id: str):
    session = db()
    device = _device(device_id)
    items = telemetry_service.ingest(session, device, request.get_json(silent=True), now=clock.now(),
                                     remote_ip=request.remote_addr)
    session.commit()
    notifications.dispatch(items)
    return jsonify(status="ok")


@bp.post("/<device_id>/plant-assessments")
def assess_plant(device_id: str):
    session = db()
    device = _device(device_id)
    request.max_content_length = plant_health.MAX_IMAGE_BYTES + 64 * 1024
    photo = request.files.get("photo")
    if photo is None:
        raise ValidationError("請用 multipart 欄位 photo 上傳照片")
    payload = photo.stream.read(plant_health.MAX_IMAGE_BYTES + 1)
    result = plant_health.save_assessment(session, device.id, payload, clock.now())
    session.commit()
    return ok(result, 201)


@bp.get("/<device_id>/control")
def control(device_id: str):
    session = db()
    device = _device(device_id)
    now = clock.now()
    ctrl = control_service.ensure_control(session, device, now)
    settings = control_service.ensure_settings(session, device, now)
    session.commit()
    return Response(control_service.render_csv(ctrl, settings), mimetype="text/plain")
