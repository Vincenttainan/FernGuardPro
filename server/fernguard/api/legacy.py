"""舊韌體相容層：/sensor 與 /device-control 對應到 LEGACY_DEVICE_ID（不檢查金鑰）。

讓尚未更新韌體的 ESP32 可以繼續運作；更新完成後在 .env 設定 ENABLE_LEGACY_API=false 關閉。
"""
from __future__ import annotations

from flask import Blueprint, Response, current_app, jsonify, request

from .. import clock
from ..extensions import db
from ..services import control as control_service
from ..services import telemetry as telemetry_service
from ..services.devices import require_device
from ..services.notify import notifications

bp = Blueprint("legacy", __name__)


def _legacy_device():
    return require_device(db(), current_app.config["LEGACY_DEVICE_ID"])


@bp.post("/sensor")
def receive_sensor():
    session = db()
    device = _legacy_device()
    items = telemetry_service.ingest(session, device, request.get_json(silent=True), now=clock.now(),
                                     remote_ip=request.remote_addr)
    session.commit()
    notifications.dispatch(items)
    return jsonify(status="ok")


@bp.get("/device-control")
def device_control():
    session = db()
    device = _legacy_device()
    now = clock.now()
    ctrl = control_service.ensure_control(session, device, now)
    settings = control_service.ensure_settings(session, device, now)
    session.commit()
    return Response(control_service.render_csv(ctrl, settings), mimetype="text/plain")
