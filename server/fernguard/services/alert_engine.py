"""告警引擎（實作計畫第 8 節）。

狀態：normal → pending（記憶體）→ firing → acknowledged → resolved（寫入 alert_events）

- 持續時間：超標持續 duration_s 秒才觸發。
- 遲滯：回到 clear_threshold 以內並維持 RESOLVE_HOLD_SECONDS 秒才解除。
- 離線：由背景工作 sweep() 檢查；收到 telemetry 立即解除。
- 感測器異常：溫濕度連續缺值 SENSOR_FAULT_SECONDS 秒。
- 重複通知：critical 告警未確認時，每 RENOTIFY_MINUTES 分鐘再通知一次。

pending 等暫態只存在記憶體，伺服器重啟後重新計時即可。
所有方法都接收 now 參數，測試時可以直接控制時間。
"""
from __future__ import annotations

import math
import threading
from typing import Any, Optional

from sqlalchemy.orm import Session

from ..config import Config
from ..domain.errors import Conflict, NotFound
from ..domain.limits import METRICS, SENSOR_FAULT_METRIC
from ..models import AlertEvent, AlertRule, Device
from ..notifiers.base import Notification
from ..repositories import alerts as alert_repo
from ..repositories import devices as device_repo
from . import presence as presence_mod
from .notify import notifications as notifier
from .views import event_view


def _finite(value: Any) -> bool:
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)


def _fmt(value: float) -> str:
    return f"{value:.1f}".rstrip("0").rstrip(".") if not float(value).is_integer() else str(int(value))


def _duration_text(seconds: int) -> str:
    if seconds >= 60:
        return f"{seconds // 60} 分鐘"
    return f"{seconds} 秒"


def describe_threshold(metric: str, operator: str, threshold: float, value: float, held_s: int) -> str:
    spec = METRICS[metric]
    direction = "高於" if operator == "gt" else "低於"
    held = f"，已持續 {_duration_text(held_s)}" if held_s > 0 else ""
    return f"{spec.label} {_fmt(value)}{spec.unit}（{direction} {_fmt(threshold)}{spec.unit}{held}）"


class AlertEngine:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._pending: dict[tuple[int, str], int] = {}  # (rule_id, device_id) -> 超標開始時間
        self._clearing: dict[int, int] = {}              # event_id -> 回到正常開始時間
        self._sensor_missing: dict[str, int] = {}        # device_id -> 溫濕度缺值開始時間

    def reset(self) -> None:
        with self._lock:
            self._pending.clear()
            self._clearing.clear()
            self._sensor_missing.clear()

    # ------------------------------------------------------------ rules

    @staticmethod
    def effective_rules(session: Session, device: Device) -> list[AlertRule]:
        """溫室規則＋裝置覆寫規則（同 metric＋operator 時以裝置規則為準），只回傳啟用且裝置有該感測器的規則。"""
        rules = alert_repo.rules_for_greenhouse(session, device.greenhouse_id)
        device_rules = [r for r in rules if r.device_id == device.id]
        overridden = {(r.metric, r.operator) for r in device_rules}
        merged = [r for r in rules if r.device_id is None and (r.metric, r.operator) not in overridden] + device_rules
        sensors = set(device.capabilities.get("sensors", []))
        return [
            r for r in merged
            if r.enabled and (METRICS[r.metric].sensor is None or METRICS[r.metric].sensor in sensors)
        ]

    # ------------------------------------------------------------ helpers

    def _fire(self, session: Session, device: Device, *, rule: Optional[AlertRule], metric: str, operator: str,
              threshold: float, severity: str, started_at: int, value: Optional[float], message: str,
              now: int) -> Notification:
        event = AlertEvent(
            rule_id=rule.id if rule else None, device_id=device.id, metric=metric, operator=operator,
            threshold=threshold, severity=severity, status="firing", started_at=started_at,
            peak_value=value, last_value=value, message=message, last_notified_at=now,
        )
        event.device = device
        session.add(event)
        session.flush()
        return notifier.build("firing", event_view(event))

    def _resolve(self, event: AlertEvent, now: int, note: Optional[str] = None) -> Notification:
        event.status = "resolved"
        event.resolved_at = now
        if note:
            event.message = f"{event.message}（{note}）"
        with self._lock:
            self._clearing.pop(event.id, None)
        return notifier.build("resolved", event_view(event))

    # ------------------------------------------------------------ telemetry

    def evaluate_telemetry(self, session: Session, device: Device, values: dict[str, Any],
                           now: int) -> list[Notification]:
        out: list[Notification] = []
        rules = self.effective_rules(session, device)
        open_events = alert_repo.open_events_for_device(session, device.id)
        by_rule = {e.rule_id: e for e in open_events if e.rule_id is not None and e.metric in METRICS}
        threshold_rules = [r for r in rules if r.metric != "offline"]
        active_ids = {r.id for r in threshold_rules}

        with self._lock:
            for rule in threshold_rules:
                spec = METRICS[rule.metric]
                value = values.get(spec.field) if spec.field else None
                key = (rule.id, device.id)
                event = by_rule.get(rule.id)
                if not _finite(value):
                    self._pending.pop(key, None)
                    continue
                breach = value > rule.threshold if rule.operator == "gt" else value < rule.threshold
                if event is not None:
                    event.last_value = value
                    if event.peak_value is None or (
                        value > event.peak_value if rule.operator == "gt" else value < event.peak_value
                    ):
                        event.peak_value = value
                    cleared = value <= rule.clear_threshold if rule.operator == "gt" else value >= rule.clear_threshold
                    if cleared:
                        since = self._clearing.setdefault(event.id, now)
                        if now - since >= Config.RESOLVE_HOLD_SECONDS:
                            out.append(self._resolve(event, now))
                    else:
                        self._clearing.pop(event.id, None)
                    continue
                if breach:
                    since = self._pending.setdefault(key, now)
                    if now - since >= rule.duration_s:
                        self._pending.pop(key, None)
                        message = describe_threshold(rule.metric, rule.operator, rule.threshold, value, now - since)
                        out.append(self._fire(
                            session, device, rule=rule, metric=rule.metric, operator=rule.operator,
                            threshold=rule.threshold, severity=rule.severity, started_at=since, value=value,
                            message=message, now=now,
                        ))
                else:
                    self._pending.pop(key, None)

            # 規則被刪除或停用：自動解除對應事件
            for event in open_events:
                if event.metric in ("offline", SENSOR_FAULT_METRIC) or event.status == "resolved":
                    continue
                if event.rule_id is None or event.rule_id not in active_ids:
                    out.append(self._resolve(event, now, "規則已移除或停用"))

            # 收到資料即代表裝置已恢復連線
            for event in open_events:
                if event.metric == "offline" and event.status != "resolved":
                    out.append(self._resolve(event, now))

            out.extend(self._track_sensor_health(device, values, open_events, now))
        return out

    def _track_sensor_health(self, device: Device, values: dict[str, Any], open_events: list[AlertEvent],
                             now: int) -> list[Notification]:
        sensors = set(device.capabilities.get("sensors", []))
        watched = [f for f in ("temperature", "humidity") if f in sensors]
        if not watched:
            return []
        missing = any(not _finite(values.get(f)) for f in watched)
        if missing:
            self._sensor_missing.setdefault(device.id, now)
            return []
        self._sensor_missing.pop(device.id, None)
        return [
            self._resolve(e, now) for e in open_events
            if e.metric == SENSOR_FAULT_METRIC and e.status != "resolved"
        ]

    # ------------------------------------------------------------ periodic sweep

    def sweep(self, session: Session, now: int) -> list[Notification]:
        out: list[Notification] = []
        open_events = alert_repo.all_open_events(session)
        open_by_device: dict[str, list[AlertEvent]] = {}
        for event in open_events:
            open_by_device.setdefault(event.device_id, []).append(event)

        for device in device_repo.list_devices(session):
            events = open_by_device.get(device.id, [])
            out.extend(self._check_offline(session, device, events, now))
            out.extend(self._check_sensor_fault(session, device, events, now))

        renotify_after = Config.RENOTIFY_MINUTES * 60
        for event in open_events:
            if (event.status == "firing" and event.severity == "critical"
                    and event.last_notified_at is not None and now - event.last_notified_at >= renotify_after):
                event.last_notified_at = now
                out.append(notifier.build("renotify", event_view(event)))
        return out

    def _check_offline(self, session: Session, device: Device, events: list[AlertEvent],
                       now: int) -> list[Notification]:
        offline_rules = [r for r in self.effective_rules(session, device) if r.metric == "offline"]
        open_offline = [e for e in events if e.metric == "offline"]
        if not offline_rules:
            return [self._resolve(e, now, "規則已移除或停用") for e in open_offline]
        if device.last_seen_at is None:  # 從未上線的裝置不發離線告警
            return []
        rule = min(offline_rules, key=lambda r: r.threshold)
        age = now - device.last_seen_at
        if age > rule.threshold and not open_offline:
            message = f"裝置已 {_duration_text(age)} 未回報（門檻 {_fmt(rule.threshold)} 秒）"
            return [self._fire(
                session, device, rule=rule, metric="offline", operator="gt", threshold=rule.threshold,
                severity=rule.severity, started_at=device.last_seen_at, value=float(age), message=message, now=now,
            )]
        for event in open_offline:
            event.last_value = float(age)
            event.peak_value = float(age)
        if age <= rule.threshold:
            return [self._resolve(e, now) for e in open_offline]
        return []

    def _check_sensor_fault(self, session: Session, device: Device, events: list[AlertEvent],
                            now: int) -> list[Notification]:
        with self._lock:
            since = self._sensor_missing.get(device.id)
        if since is None or now - since < Config.SENSOR_FAULT_SECONDS:
            return []
        if presence_mod.presence(device.last_seen_at, now) != presence_mod.ONLINE:
            return []
        if any(e.metric == SENSOR_FAULT_METRIC for e in events):
            return []
        message = f"溫濕度感測器已連續 {_duration_text(now - since)} 沒有有效讀值，請檢查 DHT22 接線"
        return [self._fire(
            session, device, rule=None, metric=SENSOR_FAULT_METRIC, operator="gt", threshold=0,
            severity="warning", started_at=since, value=None, message=message, now=now,
        )]

    # ------------------------------------------------------------ user actions

    def acknowledge(self, session: Session, event_id: int, username: str, now: int) -> AlertEvent:
        event = alert_repo.get_event(session, event_id)
        if event is None:
            raise NotFound("找不到告警事件")
        if event.status == "resolved":
            raise Conflict("告警已解除，不需要確認", code="ALREADY_RESOLVED")
        if event.status == "firing":
            event.status = "acknowledged"
            event.acknowledged_at = now
            event.acknowledged_by = username
            device_repo.add_audit(session, ts=now, actor=username, action="alert.ack", device_id=event.device_id,
                                  detail={"event_id": event.id, "metric": event.metric})
        return event


engine = AlertEngine()
