"""裝置在線狀態判定（實作計畫 8.2）。"""
from __future__ import annotations

from typing import Optional

from ..config import Config

ONLINE = "online"
STALE = "stale"
OFFLINE = "offline"
NEVER = "never"


def presence(last_seen_at: Optional[int], now: int) -> str:
    if last_seen_at is None:
        return NEVER
    age = now - last_seen_at
    if age <= Config.ONLINE_SECONDS:
        return ONLINE
    if age <= Config.OFFLINE_SECONDS:
        return STALE
    return OFFLINE


def age_seconds(last_seen_at: Optional[int], now: int) -> Optional[int]:
    return None if last_seen_at is None else max(0, now - last_seen_at)
