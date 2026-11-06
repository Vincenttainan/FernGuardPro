"""告警規則與告警事件的存取。"""
from __future__ import annotations

from typing import Optional

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..domain.limits import METRICS
from ..models import AlertEvent, AlertRule, Device

OPEN_STATUSES = ("firing", "acknowledged")


def rules_for_greenhouse(session: Session, greenhouse_id: str) -> list[AlertRule]:
    """排序：溫室規則在前、裝置覆寫在後；同一層依 METRICS 定義順序（溫度、濕度…離線），上限在下限之前。"""
    rules = session.scalars(select(AlertRule).where(AlertRule.greenhouse_id == greenhouse_id))
    order = {key: i for i, key in enumerate(METRICS)}
    return sorted(rules, key=lambda r: (r.device_id is not None, r.device_id or "", order.get(r.metric, 99),
                                        r.operator != "gt", r.id))


def get_rule(session: Session, rule_id: int) -> Optional[AlertRule]:
    return session.get(AlertRule, rule_id)


def get_event(session: Session, event_id: int) -> Optional[AlertEvent]:
    return session.get(AlertEvent, event_id)


def open_events_for_device(session: Session, device_id: str) -> list[AlertEvent]:
    stmt = select(AlertEvent).where(AlertEvent.device_id == device_id, AlertEvent.status.in_(OPEN_STATUSES))
    return list(session.scalars(stmt))


def all_open_events(session: Session) -> list[AlertEvent]:
    stmt = select(AlertEvent).where(AlertEvent.status.in_(OPEN_STATUSES))
    return list(session.scalars(stmt))


def query_events(session: Session, *, statuses: tuple[str, ...] | None, greenhouse_id: str | None,
                 device_id: str | None, severity: str | None, since: int | None, limit: int) -> list[AlertEvent]:
    stmt = select(AlertEvent).options(selectinload(AlertEvent.device).selectinload(Device.greenhouse))
    if statuses:
        stmt = stmt.where(AlertEvent.status.in_(statuses))
    if device_id:
        stmt = stmt.where(AlertEvent.device_id == device_id)
    if greenhouse_id:
        stmt = stmt.join(Device, Device.id == AlertEvent.device_id).where(Device.greenhouse_id == greenhouse_id)
    if severity:
        stmt = stmt.where(AlertEvent.severity == severity)
    if since is not None:
        # 與時間範圍有交集：尚未解除，或解除時間晚於 since
        stmt = stmt.where(or_(AlertEvent.resolved_at.is_(None), AlertEvent.resolved_at >= since))
    stmt = stmt.order_by(AlertEvent.started_at.desc(), AlertEvent.id.desc()).limit(limit)
    return list(session.scalars(stmt))
