"""開發與測試用：把通知印到終端機（log）。"""
from __future__ import annotations

import logging

from .base import Notification

log = logging.getLogger("fernguard.notify")


class ConsoleNotifier:
    name = "console"
    label = "終端機（開發用）"

    @property
    def configured(self) -> bool:
        return True

    def send(self, notification: Notification) -> None:
        log.warning("[NOTIFY:%s] %s", notification.kind, notification.text.replace("\n", " | "))
