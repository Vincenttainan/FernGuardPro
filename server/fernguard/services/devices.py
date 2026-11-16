"""溫室與裝置管理、裝置金鑰。

金鑰為 secrets.token_urlsafe 產生的高熵隨機字串，資料庫只存 SHA-256；明文只在建立／重設時回傳一次。
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Any, Optional

from sqlalchemy.orm import Session

from ..domain.crop_profiles import BUILTIN_PROFILES
from ..domain.errors import Conflict, NotFound, Unauthorized
from ..domain.validation import (
    validate_device_create,
    validate_device_update,
    validate_greenhouse_create,
    validate_greenhouse_update,
)
from ..models import CropProfile, Device, Greenhouse
from ..repositories import devices as device_repo
from .control import ensure_control, ensure_settings


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def generate_key() -> str:
    return secrets.token_urlsafe(24)


def authenticate_device(session: Session, device_id: str, key: Optional[str]) -> Device:
    """驗證裝置金鑰；裝置不存在與金鑰錯誤回傳相同錯誤，避免洩漏裝置是否存在。"""
    device = device_repo.get_device(session, device_id)
    if device is None or not key or not hmac.compare_digest(device.api_key_hash, hash_key(key)):
        raise Unauthorized("Invalid device id or key", code="INVALID_DEVICE_KEY")
    return device


def require_device(session: Session, device_id: str) -> Device:
    device = device_repo.get_device(session, device_id)
    if device is None:
        raise NotFound("找不到裝置")
    return device


def require_greenhouse(session: Session, greenhouse_id: str) -> Greenhouse:
    greenhouse = device_repo.get_greenhouse(session, greenhouse_id)
    if greenhouse is None:
        raise NotFound("找不到溫室")
    return greenhouse


# ---------------------------------------------------------------- crop profiles

def seed_builtin_profiles(session: Session) -> None:
    for item in BUILTIN_PROFILES:
        profile = device_repo.get_crop_profile(session, item["id"])
        if profile is None:
            session.add(CropProfile(builtin=True, **item))
        else:
            profile.name = item["name"]
            profile.description = item["description"]
            profile.control_defaults = item["control_defaults"]
            profile.alert_defaults = item["alert_defaults"]
    session.flush()


# ---------------------------------------------------------------- greenhouses

def create_greenhouse(session: Session, raw: Any, *, actor: str, now: int) -> Greenhouse:
    data = validate_greenhouse_create(raw)
    if device_repo.get_greenhouse(session, data["id"]) is not None:
        raise Conflict("溫室 ID 已存在", code="DUPLICATE_ID")
    count = len(device_repo.list_greenhouses(session))
    greenhouse = Greenhouse(created_at=now, sort_order=count, **data)
    session.add(greenhouse)
    device_repo.add_audit(session, ts=now, actor=actor, action="greenhouse.create", greenhouse_id=data["id"])
    session.flush()
    return greenhouse


def update_greenhouse(session: Session, greenhouse: Greenhouse, raw: Any, *, actor: str, now: int) -> Greenhouse:
    data = validate_greenhouse_update(raw)
    for key, value in data.items():
        setattr(greenhouse, key, value)
    device_repo.add_audit(session, ts=now, actor=actor, action="greenhouse.update", greenhouse_id=greenhouse.id,
                          detail=data)
    return greenhouse


def delete_greenhouse(session: Session, greenhouse: Greenhouse, *, actor: str, now: int) -> None:
    if greenhouse.devices:
        raise Conflict("溫室內還有裝置，請先刪除或移出裝置", code="NOT_EMPTY")
    device_repo.add_audit(session, ts=now, actor=actor, action="greenhouse.delete", greenhouse_id=greenhouse.id)
    session.delete(greenhouse)


# ---------------------------------------------------------------- devices

def create_device(session: Session, raw: Any, *, actor: str, now: int,
                  key: Optional[str] = None) -> tuple[Device, str]:
    data = validate_device_create(raw)
    if device_repo.get_device(session, data["id"]) is not None:
        raise Conflict("裝置 ID 已存在", code="DUPLICATE_ID")
    greenhouse = require_greenhouse(session, data["greenhouse_id"])
    plain_key = key or generate_key()
    device = Device(api_key_hash=hash_key(plain_key), created_at=now, **data)
    session.add(device)
    session.flush()
    defaults = greenhouse.crop_profile.control_defaults if greenhouse.crop_profile else None
    ensure_settings(session, device, now, defaults)
    ensure_control(session, device, now)
    device_repo.add_audit(session, ts=now, actor=actor, action="device.create", device_id=device.id,
                          greenhouse_id=greenhouse.id)
    return device, plain_key


def update_device(session: Session, device: Device, raw: Any, *, actor: str, now: int) -> Device:
    data = validate_device_update(raw)
    for key, value in data.items():
        setattr(device, key, value)
    device_repo.add_audit(session, ts=now, actor=actor, action="device.update", device_id=device.id,
                          greenhouse_id=device.greenhouse_id, detail={k: v for k, v in data.items()})
    return device


def rotate_key(session: Session, device: Device, *, actor: str, now: int) -> str:
    plain_key = generate_key()
    device.api_key_hash = hash_key(plain_key)
    device_repo.add_audit(session, ts=now, actor=actor, action="device.rotate_key", device_id=device.id,
                          greenhouse_id=device.greenhouse_id)
    return plain_key


def delete_device(session: Session, device: Device, *, actor: str, now: int) -> None:
    device_repo.add_audit(session, ts=now, actor=actor, action="device.delete", device_id=device.id,
                          greenhouse_id=device.greenhouse_id)
    session.delete(device)
