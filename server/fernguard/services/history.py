"""歷史曲線：依時段彙整約 180 個點，統計值使用原始紀錄。"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..config import Config
from ..domain.errors import ValidationError
from ..domain.limits import FIELD_TO_METRIC, HISTORY_FIELDS
from ..models import Device
from ..repositories import alerts as alert_repo
from ..repositories import readings as reading_repo


def bucket_seconds_for(hours: int) -> int:
    return max(Config.HISTORY_INTERVAL_SECONDS, (hours * 3600 + Config.HISTORY_POINTS - 1) // Config.HISTORY_POINTS)


def chart(session: Session, device: Device, metric: str, hours: int, now: int) -> dict[str, Any]:
    if metric not in HISTORY_FIELDS:
        raise ValidationError("Unsupported metric")
    if hours not in Config.HISTORY_HOURS_CHOICES:
        raise ValidationError("hours 只能是 " + "、".join(str(h) for h in Config.HISTORY_HOURS_CHOICES))
    column = HISTORY_FIELDS[metric]
    start = now - hours * 3600
    bucket = bucket_seconds_for(hours)
    points = reading_repo.bucketed_series(session, device.id, column, start, now, bucket)
    stats = reading_repo.series_stats(session, device.id, column, start, now)

    alert_metric = FIELD_TO_METRIC.get(column)
    periods = []
    if alert_metric:
        events = alert_repo.query_events(session, statuses=None, greenhouse_id=None, device_id=device.id,
                                         severity=None, since=start, limit=200)
        for event in events:
            if event.metric != alert_metric:
                continue
            periods.append({
                "start": max(event.started_at, start),
                "end": event.resolved_at,
                "severity": event.severity,
                "event_id": event.id,
            })
    return {
        "device_id": device.id,
        "metric": metric,
        "hours": hours,
        "bucket_seconds": bucket,
        "points": [{"ts": ts, "value": round(value, 3)} for ts, value in points],
        "stats": stats,
        "sample_interval_seconds": Config.HISTORY_INTERVAL_SECONDS,
        "retention_days": Config.RETENTION_DAYS,
        "alert_periods": periods,
    }


def purge_expired(session: Session, now: int) -> int:
    return reading_repo.purge_before(session, now - Config.RETENTION_DAYS * 86400)
