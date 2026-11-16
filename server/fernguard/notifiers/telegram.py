"""Telegram Bot 通知。

設定方式：在 server/.env 填入 TELEGRAM_BOT_TOKEN（向 @BotFather 申請）與
TELEGRAM_CHAT_ID（先傳訊息給 bot，再查 https://api.telegram.org/bot<TOKEN>/getUpdates）。
"""
from __future__ import annotations

import requests

from .base import Notification


class TelegramNotifier:
    name = "telegram"
    label = "Telegram Bot"

    def __init__(self, token: str, chat_id: str, timeout: float = 8):
        self.token = token
        self.chat_id = chat_id
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self.token and self.chat_id)

    def send(self, notification: Notification) -> None:
        if not self.configured:
            raise RuntimeError("Telegram 尚未設定 TELEGRAM_BOT_TOKEN／TELEGRAM_CHAT_ID")
        response = requests.post(
            f"https://api.telegram.org/bot{self.token}/sendMessage",
            json={"chat_id": self.chat_id, "text": notification.text, "disable_web_page_preview": True},
            timeout=self.timeout,
        )
        if response.status_code != 200:
            raise RuntimeError(f"Telegram API 回應 {response.status_code}: {response.text[:200]}")
