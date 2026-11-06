"""背景工作：離線／感測器異常偵測與重複通知（每 10 秒）、資料保留期清理（每小時）。"""
from __future__ import annotations

import logging
import threading
from typing import Any

from . import clock
from .extensions import db_session
from .services.alert_engine import engine as alert_engine
from .services.history import purge_expired
from .services.notify import notifications

log = logging.getLogger("fernguard.jobs")

_started = False
_stop = threading.Event()


def run_presence_sweep() -> None:
    with db_session() as session:
        items = alert_engine.sweep(session, clock.now())
    notifications.dispatch(items)


def run_retention_purge() -> int:
    with db_session() as session:
        removed = purge_expired(session, clock.now())
    if removed:
        log.info("已清除 %d 筆過期歷史資料", removed)
    return removed


def _loop(config: Any) -> None:
    last_purge = 0.0
    while not _stop.wait(config["PRESENCE_SWEEP_SECONDS"]):
        try:
            run_presence_sweep()
        except Exception:  # noqa: BLE001 背景工作不可中斷
            log.exception("presence sweep failed")
        now = clock.now()
        if now - last_purge >= config["RETENTION_SWEEP_SECONDS"]:
            last_purge = now
            try:
                run_retention_purge()
            except Exception:  # noqa: BLE001
                log.exception("retention purge failed")


def start(config: Any) -> None:
    global _started
    if _started:
        return
    _started = True
    _stop.clear()
    threading.Thread(target=_loop, args=(config,), name="fernguard-jobs", daemon=True).start()
    log.info("背景工作已啟動")


def stop() -> None:
    _stop.set()
