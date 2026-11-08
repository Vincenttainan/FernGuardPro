"""歷史感測資料的存取。所有查詢都以 (device_id, ts) 索引為條件。"""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from ..models import SensorReading


def add_reading(session: Session, device_id: str, ts: int, values: dict[str, Any]) -> None:
    session.add(SensorReading(device_id=device_id, ts=ts, **values))


def add_readings(session: Session, rows: list[dict[str, Any]]) -> None:
    """大量寫入歷史資料（每列需含 device_id 與 ts）。"""
    if rows:
        session.execute(insert(SensorReading), rows)


def last_reading_ts(session: Session, device_id: str) -> Optional[int]:
    return session.scalar(select(func.max(SensorReading.ts)).where(SensorReading.device_id == device_id))


def column_values(session: Session, device_id: str, column: str, start: int) -> list[float]:
    col = getattr(SensorReading, column)
    stmt = select(col).where(SensorReading.device_id == device_id, SensorReading.ts >= start, col.is_not(None))
    return [float(v) for v in session.scalars(stmt)]


def bucketed_series(session: Session, device_id: str, column: str, start: int, end: int,
                    bucket_seconds: int) -> list[tuple[int, float]]:
    col = getattr(SensorReading, column)
    bucket = ((SensorReading.ts // bucket_seconds) * bucket_seconds).label("bucket")
    stmt = (
        select(bucket, func.avg(col))
        .where(SensorReading.device_id == device_id, SensorReading.ts >= start, SensorReading.ts <= end,
               col.is_not(None))
        .group_by(bucket)
        .order_by(bucket)
    )
    return [(int(b), float(v)) for b, v in session.execute(stmt)]


def series_stats(session: Session, device_id: str, column: str, start: int, end: int) -> dict[str, Any]:
    col = getattr(SensorReading, column)
    row = session.execute(
        select(func.min(col), func.max(col), func.avg(col), func.count(col))
        .where(SensorReading.device_id == device_id, SensorReading.ts >= start, SensorReading.ts <= end,
               col.is_not(None))
    ).one()
    return {"minimum": row[0], "maximum": row[1], "average": row[2], "count": row[3]}


def sparkline_rows(session: Session, device_ids: list[str], column: str, start: int,
                   bucket_seconds: int) -> list[tuple[str, int, float]]:
    if not device_ids:
        return []
    col = getattr(SensorReading, column)
    bucket = ((SensorReading.ts // bucket_seconds) * bucket_seconds).label("bucket")
    stmt = (
        select(SensorReading.device_id, bucket, func.avg(col))
        .where(SensorReading.device_id.in_(device_ids), SensorReading.ts >= start, col.is_not(None))
        .group_by(SensorReading.device_id, bucket)
        .order_by(SensorReading.device_id, bucket)
    )
    return [(d, int(b), float(v)) for d, b, v in session.execute(stmt)]


def purge_before(session: Session, cutoff: int) -> int:
    result = session.execute(delete(SensorReading).where(SensorReading.ts < cutoff))
    return result.rowcount or 0


def count(session: Session, device_id: str | None = None) -> int:
    stmt = select(func.count(SensorReading.id))
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
    return int(session.scalar(stmt) or 0)
