"""溫室、裝置、裝置狀態、作物設定檔、使用者的資料存取。"""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..models import (
    AuditLog,
    CropProfile,
    Device,
    DeviceControl,
    DeviceLatest,
    DeviceSettings,
    Greenhouse,
    User,
)

# ---------------------------------------------------------------- greenhouses


def list_greenhouses(session: Session) -> list[Greenhouse]:
    stmt = (
        select(Greenhouse)
        .options(
            selectinload(Greenhouse.devices).selectinload(Device.latest),
            selectinload(Greenhouse.crop_profile),
        )
        .order_by(Greenhouse.sort_order, Greenhouse.id)
    )
    return list(session.scalars(stmt))


def get_greenhouse(session: Session, greenhouse_id: str) -> Optional[Greenhouse]:
    return session.get(Greenhouse, greenhouse_id)


def add(session: Session, obj: Any) -> Any:
    session.add(obj)
    return obj


def delete(session: Session, obj: Any) -> None:
    session.delete(obj)


# ---------------------------------------------------------------- devices


def list_devices(session: Session) -> list[Device]:
    stmt = select(Device).options(selectinload(Device.latest)).order_by(Device.greenhouse_id, Device.id)
    return list(session.scalars(stmt))


def get_device(session: Session, device_id: str) -> Optional[Device]:
    return session.get(Device, device_id)


def get_latest(session: Session, device_id: str) -> Optional[DeviceLatest]:
    return session.get(DeviceLatest, device_id)


def get_control(session: Session, device_id: str) -> Optional[DeviceControl]:
    return session.get(DeviceControl, device_id)


def get_settings(session: Session, device_id: str) -> Optional[DeviceSettings]:
    return session.get(DeviceSettings, device_id)


# ---------------------------------------------------------------- crop profiles


def list_crop_profiles(session: Session) -> list[CropProfile]:
    return list(session.scalars(select(CropProfile).order_by(CropProfile.name)))


def get_crop_profile(session: Session, profile_id: str) -> Optional[CropProfile]:
    return session.get(CropProfile, profile_id)


# ---------------------------------------------------------------- users


def get_user(session: Session, user_id: int) -> Optional[User]:
    return session.get(User, user_id)


def get_user_by_name(session: Session, username: str) -> Optional[User]:
    return session.scalar(select(User).where(User.username == username))


def count_users(session: Session) -> int:
    return len(list(session.scalars(select(User.id))))


# ---------------------------------------------------------------- audit


def add_audit(session: Session, *, ts: int, actor: str, action: str, device_id: str | None = None,
              greenhouse_id: str | None = None, detail: dict[str, Any] | None = None) -> None:
    session.add(AuditLog(ts=ts, actor=actor, action=action, device_id=device_id,
                         greenhouse_id=greenhouse_id, detail=detail or {}))


def list_audit(session: Session, *, device_id: str | None, greenhouse_id: str | None, limit: int) -> list[AuditLog]:
    stmt = select(AuditLog)
    if device_id:
        stmt = stmt.where(AuditLog.device_id == device_id)
    if greenhouse_id:
        stmt = stmt.where(AuditLog.greenhouse_id == greenhouse_id)
    stmt = stmt.order_by(AuditLog.ts.desc(), AuditLog.id.desc()).limit(limit)
    return list(session.scalars(stmt))
