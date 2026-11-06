"""總覽頁資料：所有溫室與節點的摘要、KPI、進行中告警、24 小時迷你曲線。"""
from __future__ import annotations

from collections import Counter
from typing import Any

from sqlalchemy.orm import Session

from ..repositories import alerts as alert_repo
from ..repositories import devices as device_repo
from ..repositories import readings as reading_repo
from .presence import ONLINE
from .views import device_view, event_view, greenhouse_view

SPARK_HOURS = 24
SPARK_BUCKET = 3600


def active_alert_counts(session: Session) -> Counter[str]:
    return Counter(e.device_id for e in alert_repo.all_open_events(session))


def build(session: Session, now: int) -> dict[str, Any]:
    greenhouses = device_repo.list_greenhouses(session)
    open_events = alert_repo.query_events(session, statuses=("firing", "acknowledged"), greenhouse_id=None,
                                          device_id=None, severity=None, since=None, limit=500)
    counts = Counter(e.device_id for e in open_events)

    device_ids = [d.id for g in greenhouses for d in g.devices]
    spark: dict[str, list[dict[str, Any]]] = {}
    for device_id, ts, value in reading_repo.sparkline_rows(session, device_ids, "temperature",
                                                            now - SPARK_HOURS * 3600, SPARK_BUCKET):
        spark.setdefault(device_id, []).append({"ts": ts, "value": round(value, 2)})

    gh_out = []
    total = online = 0
    for greenhouse in greenhouses:
        devices = []
        for device in greenhouse.devices:
            view = device_view(device, now, counts.get(device.id, 0))
            view["spark"] = spark.get(device.id, [])
            devices.append(view)
            total += 1
            online += view["presence"] == ONLINE
        gh = greenhouse_view(greenhouse)
        gh["devices"] = devices
        gh["active_alerts"] = sum(counts.get(d.id, 0) for d in greenhouse.devices)
        gh_out.append(gh)

    return {
        "generated_at": now,
        "kpi": {
            "devices_total": total,
            "devices_online": online,
            "alerts_active": len(open_events),
            "alerts_critical": sum(1 for e in open_events if e.severity == "critical"),
            "alerts_unacknowledged": sum(1 for e in open_events if e.status == "firing"),
        },
        "greenhouses": gh_out,
        "active_alerts": [event_view(e) for e in open_events[:20]],
    }
