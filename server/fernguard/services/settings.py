"""控制門檻、告警規則、作物設定檔套用。"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..domain.errors import NotFound, ValidationError
from ..domain.validation import validate_alert_rules, validate_control_settings
from ..models import AlertRule, Device, Greenhouse
from ..repositories import alerts as alert_repo
from ..repositories import devices as device_repo
from .control import ensure_settings
from .views import profile_view, rule_view, settings_view

RULE_ATTRS = ("device_id", "metric", "operator", "threshold", "clear_threshold", "duration_s", "severity", "enabled")


# ---------------------------------------------------------------- control settings

def update_device_settings(session: Session, device: Device, raw: Any, *, actor: str, now: int) -> dict[str, Any]:
    values = validate_control_settings(raw)
    settings = ensure_settings(session, device, now)
    before = settings_view(settings)
    for key, value in values.items():
        setattr(settings, key, value)
    settings.updated_at = now
    after = settings_view(settings)
    changed = {k: {"from": before[k], "to": after[k]} for k in after if before[k] != after[k]}
    device_repo.add_audit(session, ts=now, actor=actor, action="settings.control", device_id=device.id,
                          greenhouse_id=device.greenhouse_id, detail={"changed": changed})
    return after


# ---------------------------------------------------------------- alert rules

def replace_alert_rules(session: Session, greenhouse: Greenhouse, raw: Any, *, actor: str,
                        now: int) -> list[dict[str, Any]]:
    """以「整包送出」的方式更新溫室的告警規則：有 id 的更新、沒有 id 的新增、未送出的刪除。"""
    rules = validate_alert_rules(raw)
    device_ids = {d.id for d in greenhouse.devices}
    seen: set[tuple[Any, str, str]] = set()
    for rule in rules:
        if rule["device_id"] is not None and rule["device_id"] not in device_ids:
            raise ValidationError(f"裝置 {rule['device_id']} 不屬於此溫室")
        key = (rule["device_id"], rule["metric"], rule["operator"])
        if key in seen:
            raise ValidationError("同一個對象不能有重複的規則（相同指標與方向）")
        seen.add(key)

    existing = {r.id: r for r in alert_repo.rules_for_greenhouse(session, greenhouse.id)}
    kept: set[int] = set()
    for rule in rules:
        rule_id = rule.pop("id")
        if rule_id is not None:
            target = existing.get(rule_id)
            if target is None:
                raise ValidationError(f"找不到規則 #{rule_id}")
            for attr in RULE_ATTRS:
                setattr(target, attr, rule[attr])
            kept.add(rule_id)
        else:
            session.add(AlertRule(greenhouse_id=greenhouse.id, **rule))
    for rule_id, target in existing.items():
        if rule_id not in kept:
            session.delete(target)
    session.flush()
    device_repo.add_audit(session, ts=now, actor=actor, action="settings.alert_rules", greenhouse_id=greenhouse.id,
                          detail={"count": len(rules)})
    return [rule_view(r) for r in alert_repo.rules_for_greenhouse(session, greenhouse.id)]


# ---------------------------------------------------------------- crop profiles

def apply_profile(session: Session, greenhouse: Greenhouse, profile_id: Any, *, apply: bool, actor: str,
                  now: int) -> dict[str, Any]:
    """預覽或套用作物設定檔：取代溫室層級的告警規則（保留裝置覆寫），並更新溫室內所有裝置的控制門檻。"""
    if not isinstance(profile_id, str):
        raise ValidationError("請選擇作物設定檔")
    profile = device_repo.get_crop_profile(session, profile_id)
    if profile is None:
        raise NotFound("找不到作物設定檔")

    current_rules = [r for r in alert_repo.rules_for_greenhouse(session, greenhouse.id) if r.device_id is None]
    control_diff = []
    for device in greenhouse.devices:
        settings = ensure_settings(session, device, now)
        control_diff.append({
            "device_id": device.id,
            "device_name": device.name,
            "before": settings_view(settings),
            "after": dict(profile.control_defaults),
        })
    result = {
        "profile": profile_view(profile, full=True),
        "current_profile": profile_view(greenhouse.crop_profile),
        "alert_rules": {
            "before": [rule_view(r) for r in current_rules],
            "after": [dict(r, device_id=None) for r in profile.alert_defaults],
        },
        "control": control_diff,
        "applied": False,
    }
    if not apply:
        return result

    validate_alert_rules([dict(r) for r in profile.alert_defaults])
    validate_control_settings(dict(profile.control_defaults))
    for rule in current_rules:
        session.delete(rule)
    session.flush()
    for rule in profile.alert_defaults:
        session.add(AlertRule(greenhouse_id=greenhouse.id, device_id=None, **rule))
    for device in greenhouse.devices:
        settings = ensure_settings(session, device, now)
        for key, value in profile.control_defaults.items():
            setattr(settings, key, value)
        settings.updated_at = now
    greenhouse.crop_profile = profile  # 設定 relationship（只改 id 不會更新已載入的關聯物件）
    device_repo.add_audit(session, ts=now, actor=actor, action="settings.apply_profile", greenhouse_id=greenhouse.id,
                          detail={"profile_id": profile.id})
    session.flush()
    result["applied"] = True
    return result
