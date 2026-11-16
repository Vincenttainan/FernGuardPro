"""通知派送：以背景執行緒送出，失敗只記錄 log，不影響資料接收。"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ..notifiers.base import Notification
from ..notifiers.console import ConsoleNotifier
from ..notifiers.telegram import TelegramNotifier

log = logging.getLogger("fernguard.notify")

SEVERITY_ICON = {"critical": "🔴", "warning": "🟠"}
SEVERITY_LABEL = {"critical": "嚴重", "warning": "注意"}


def format_text(kind: str, event: dict[str, Any], base_url: str) -> str:
    place = f"{event.get('greenhouse_name') or '-'}／{event.get('device_name') or event.get('device_id')}"
    link = f"{base_url.rstrip('/')}/devices/{event.get('device_id')}"
    if kind == "resolved":
        head = f"✅ [已恢復] {place}"
    elif kind == "renotify":
        head = f"{SEVERITY_ICON.get(event['severity'], '⚠️')} [仍未處理・{SEVERITY_LABEL.get(event['severity'], '')}] {place}"
    else:
        head = f"{SEVERITY_ICON.get(event['severity'], '⚠️')} [{SEVERITY_LABEL.get(event['severity'], '')}] {place}"
    return f"{head}：{event.get('message', '')}\n{link}"


class NotificationService:
    def __init__(self) -> None:
        self.notifiers: list[Any] = [ConsoleNotifier()]
        self.base_url = "http://localhost:5001"
        self.synchronous = False
        self.sent: list[Notification] = []  # 測試時檢查用
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="notify")

    def configure(self, config: Any) -> None:
        self.base_url = config["PUBLIC_BASE_URL"]
        self.synchronous = bool(config["TESTING"])
        self.sent = []
        self.notifiers = [ConsoleNotifier()]
        telegram = TelegramNotifier(config["TELEGRAM_BOT_TOKEN"], config["TELEGRAM_CHAT_ID"], config["NOTIFY_TIMEOUT_SECONDS"])
        self.notifiers.append(telegram)

    def build(self, kind: str, event: dict[str, Any]) -> Notification:
        return Notification(kind=kind, text=format_text(kind, event, self.base_url), event=event)

    def dispatch(self, notifications: list[Notification]) -> None:
        for item in notifications:
            if self.synchronous:
                self.sent.append(item)
            else:
                self._executor.submit(self._send_all, item)

    def _send_all(self, item: Notification) -> list[dict[str, Any]]:
        results = []
        for notifier in self.notifiers:
            if not notifier.configured:
                continue
            try:
                notifier.send(item)
                results.append({"channel": notifier.name, "ok": True, "error": None})
            except Exception as error:  # noqa: BLE001 通知失敗不可影響主流程
                log.error("通知失敗 (%s): %s", notifier.name, error)
                results.append({"channel": notifier.name, "ok": False, "error": str(error)})
        return results

    def status(self) -> list[dict[str, Any]]:
        return [
            {"name": n.name, "label": getattr(n, "label", n.name), "configured": n.configured}
            for n in self.notifiers
        ]

    def send_test(self) -> list[dict[str, Any]]:
        item = Notification(kind="test", text="🌿 FernGuard Pro 測試通知：通知管道設定正確。")
        if self.synchronous:
            self.sent.append(item)
            return [{"channel": n.name, "ok": True, "error": None} for n in self.notifiers if n.configured]
        return self._send_all(item)


notifications = NotificationService()
