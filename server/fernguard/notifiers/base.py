"""Notifier 介面（實作計畫 8.4）。"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class Notification:
    kind: str  # firing | renotify | resolved | test
    text: str
    event: dict[str, Any] = field(default_factory=dict)


class Notifier(Protocol):
    name: str

    @property
    def configured(self) -> bool: ...

    def send(self, notification: Notification) -> None:
        """送出通知；失敗時拋出例外，由呼叫端記錄 log。"""
        ...
