"""網頁端 API（需要登入）。路徑與欄位定義見 docs/api.md。"""
from __future__ import annotations

from flask import Blueprint, request
from flask_login import login_required

from .. import clock
from ..domain.errors import ValidationError
from ..extensions import db
from ..repositories import alerts as alert_repo
from ..repositories import devices as device_repo
from ..services import control as control_service
from ..services import devices as device_service
from ..services import history as history_service
from ..services import overview as overview_service
from ..services import settings as settings_service
from ..services.alert_engine import engine as alert_engine
from ..services.notify import notifications
from ..services.views import (
    audit_view,
    control_view,
    device_view,
    event_view,
    greenhouse_view,
    profile_view,
    rule_view,
    settings_view,
)
from .common import actor, int_arg, json_body, ok

bp = Blueprint("web_api", __name__, url_prefix="/api/v1")


@bp.before_request
@login_required
def _require_login():
    """整個 blueprint 都需要登入。"""
    return None


# ---------------------------------------------------------------- overview

@bp.get("/overview")
def overview():
    return ok(overview_service.build(db(), clock.now()))


# ---------------------------------------------------------------- greenhouses

@bp.get("/greenhouses")
def list_greenhouses():
    return ok([greenhouse_view(g) for g in device_repo.list_greenhouses(db())])


@bp.post("/greenhouses")
def create_greenhouse():
    session = db()
    greenhouse = device_service.create_greenhouse(session, json_body(), actor=actor(), now=clock.now())
    session.commit()
    return ok(greenhouse_view(greenhouse), 201)


@bp.get("/greenhouses/<greenhouse_id>")
def get_greenhouse(greenhouse_id: str):
    session = db()
    greenhouse = device_service.require_greenhouse(session, greenhouse_id)
    now = clock.now()
    counts = overview_service.active_alert_counts(session)
    data = greenhouse_view(greenhouse)
    data["devices"] = [device_view(d, now, counts.get(d.id, 0)) for d in greenhouse.devices]
    return ok(data)


@bp.patch("/greenhouses/<greenhouse_id>")
def update_greenhouse(greenhouse_id: str):
    session = db()
    greenhouse = device_service.require_greenhouse(session, greenhouse_id)
    device_service.update_greenhouse(session, greenhouse, json_body(), actor=actor(), now=clock.now())
    session.commit()
    return ok(greenhouse_view(greenhouse))


@bp.delete("/greenhouses/<greenhouse_id>")
def delete_greenhouse(greenhouse_id: str):
    session = db()
    greenhouse = device_service.require_greenhouse(session, greenhouse_id)
    device_service.delete_greenhouse(session, greenhouse, actor=actor(), now=clock.now())
    session.commit()
    return ok({"deleted": greenhouse_id})


@bp.get("/greenhouses/<greenhouse_id>/alert-rules")
def get_alert_rules(greenhouse_id: str):
    session = db()
    device_service.require_greenhouse(session, greenhouse_id)
    return ok([rule_view(r) for r in alert_repo.rules_for_greenhouse(session, greenhouse_id)])


@bp.put("/greenhouses/<greenhouse_id>/alert-rules")
def put_alert_rules(greenhouse_id: str):
    session = db()
    greenhouse = device_service.require_greenhouse(session, greenhouse_id)
    body = json_body()
    rules = body.get("rules") if isinstance(body, dict) else body
    result = settings_service.replace_alert_rules(session, greenhouse, rules, actor=actor(), now=clock.now())
    session.commit()
    return ok(result)


@bp.post("/greenhouses/<greenhouse_id>/apply-profile")
def apply_profile(greenhouse_id: str):
    session = db()
    greenhouse = device_service.require_greenhouse(session, greenhouse_id)
    body = json_body()
    if not isinstance(body, dict):
        raise ValidationError("需要 JSON 物件")
    preview = body.get("preview", True)
    if type(preview) is not bool:
        raise ValidationError("preview 必須是布林值")
    result = settings_service.apply_profile(session, greenhouse, body.get("profile_id"), apply=not preview,
                                            actor=actor(), now=clock.now())
    if preview:
        session.rollback()  # 預覽可能建立預設設定列，不寫入
    else:
        session.commit()
    return ok(result)


# ---------------------------------------------------------------- crop profiles

@bp.get("/crop-profiles")
def crop_profiles():
    return ok([profile_view(p, full=True) for p in device_repo.list_crop_profiles(db())])


# ---------------------------------------------------------------- devices

@bp.get("/devices")
def list_devices():
    session = db()
    now = clock.now()
    counts = overview_service.active_alert_counts(session)
    return ok([device_view(d, now, counts.get(d.id, 0)) for d in device_repo.list_devices(session)])


@bp.post("/devices")
def create_device():
    session = db()
    device, key = device_service.create_device(session, json_body(), actor=actor(), now=clock.now())
    session.commit()
    return ok({"device": device_view(device, clock.now()), "api_key": key}, 201)


@bp.get("/devices/<device_id>")
@bp.get("/devices/<device_id>/latest")
def device_latest(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    now = clock.now()
    events = alert_repo.query_events(session, statuses=("firing", "acknowledged"), greenhouse_id=None,
                                     device_id=device.id, severity=None, since=None, limit=50)
    data = device_view(device, now, len(events))
    data["greenhouse_name"] = device.greenhouse.name
    data["alerts"] = [event_view(e) for e in events]
    settings = control_service.ensure_settings(session, device, now)
    data["settings"] = settings_view(settings)
    session.commit()
    return ok(data)


@bp.patch("/devices/<device_id>")
def update_device(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    device_service.update_device(session, device, json_body(), actor=actor(), now=clock.now())
    session.commit()
    return ok(device_view(device, clock.now()))


@bp.delete("/devices/<device_id>")
def delete_device(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    device_service.delete_device(session, device, actor=actor(), now=clock.now())
    session.commit()
    return ok({"deleted": device_id})


@bp.post("/devices/<device_id>/rotate-key")
def rotate_key(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    key = device_service.rotate_key(session, device, actor=actor(), now=clock.now())
    session.commit()
    return ok({"device_id": device.id, "api_key": key})


@bp.get("/devices/<device_id>/control")
def get_control(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    now = clock.now()
    ctrl = control_service.ensure_control(session, device, now)
    session.commit()
    return ok(control_view(ctrl, device, now))


@bp.post("/devices/<device_id>/control")
def post_control(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    now = clock.now()
    ctrl = control_service.apply_command(session, device, json_body(), actor=actor(), now=now)
    session.commit()
    return ok(control_view(ctrl, device, now))


@bp.get("/devices/<device_id>/settings")
def get_settings(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    settings = control_service.ensure_settings(session, device, clock.now())
    session.commit()
    return ok(settings_view(settings))


@bp.put("/devices/<device_id>/settings")
def put_settings(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    result = settings_service.update_device_settings(session, device, json_body(), actor=actor(), now=clock.now())
    session.commit()
    return ok(result)


@bp.get("/devices/<device_id>/history")
def device_history(device_id: str):
    session = db()
    device = device_service.require_device(session, device_id)
    metric = request.args.get("metric", "temperature")
    hours = int_arg("hours", 24, 1, 720)
    return ok(history_service.chart(session, device, metric, hours, clock.now()))


@bp.get("/devices/<device_id>/alert-rules")
def device_alert_rules(device_id: str):
    """此裝置實際生效的規則（溫室規則＋裝置覆寫），歷史圖表畫門檻線用。"""
    session = db()
    device = device_service.require_device(session, device_id)
    return ok([rule_view(r) for r in alert_engine.effective_rules(session, device)])


# ---------------------------------------------------------------- alerts

STATUS_FILTERS = {
    "active": ("firing", "acknowledged"),
    "firing": ("firing",),
    "acknowledged": ("acknowledged",),
    "resolved": ("resolved",),
    "all": None,
}


@bp.get("/alerts")
def list_alerts():
    status = request.args.get("status", "active")
    if status not in STATUS_FILTERS:
        raise ValidationError("status 只能是 " + "、".join(STATUS_FILTERS))
    severity = request.args.get("severity") or None
    if severity not in (None, "warning", "critical"):
        raise ValidationError("severity 只能是 warning 或 critical")
    events = alert_repo.query_events(
        db(), statuses=STATUS_FILTERS[status], greenhouse_id=request.args.get("greenhouse") or None,
        device_id=request.args.get("device") or None, severity=severity, since=None,
        limit=int_arg("limit", 100, 1, 500),
    )
    return ok([event_view(e) for e in events])


@bp.post("/alerts/<int:event_id>/ack")
def ack_alert(event_id: int):
    session = db()
    event = alert_engine.acknowledge(session, event_id, actor(), clock.now())
    session.commit()
    return ok(event_view(event))


# ---------------------------------------------------------------- audit / notifications

@bp.get("/audit")
def audit():
    entries = device_repo.list_audit(db(), device_id=request.args.get("device") or None,
                                     greenhouse_id=request.args.get("greenhouse") or None,
                                     limit=int_arg("limit", 50, 1, 500))
    return ok([audit_view(e) for e in entries])


@bp.get("/notifications")
def notification_status():
    return ok({"channels": notifications.status()})


@bp.post("/notifications/test")
def notification_test():
    return ok({"results": notifications.send_test()})
