"""集中管理所有設定與時間常數。

數值來源優先順序：環境變數（server/.env）> 這裡的預設值。
其他模組一律從 Config 讀取，不要在程式中散落魔術數字。
"""
from __future__ import annotations

import os
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = SERVER_DIR.parent


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    return int(raw) if raw not in (None, "") else default


class Config:
    # ---- Flask / 安全 ----
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-me")
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    REMEMBER_COOKIE_HTTPONLY = True
    REMEMBER_COOKIE_SAMESITE = "Lax"
    ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
    ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "fernguard")

    # ---- 資料庫（只使用 SQLite）----
    SQLITE_PATH = os.environ.get("SQLITE_PATH", str(SERVER_DIR / "instance" / "fernguard.db"))

    # ---- 網路 ----
    HOST = os.environ.get("HOST", "0.0.0.0")
    PORT = _env_int("PORT", 5001)
    PUBLIC_BASE_URL = os.environ.get("PUBLIC_BASE_URL", "http://localhost:5001")

    # ---- 前端（Vite 建置結果）----
    FRONTEND_DIST = os.environ.get("FRONTEND_DIST", str(PROJECT_DIR / "web" / "dist"))

    # ---- 舊韌體相容層 ----
    ENABLE_LEGACY_API = _env_bool("ENABLE_LEGACY_API", True)
    LEGACY_DEVICE_ID = os.environ.get("LEGACY_DEVICE_ID", "gh-a-01")

    # ---- 在線狀態（秒）----
    ONLINE_SECONDS = 15   # ≤ 15 秒：online
    OFFLINE_SECONDS = 60  # 15～60 秒：stale；> 60 秒：offline

    # ---- 歷史資料 ----
    HISTORY_INTERVAL_SECONDS = _env_int("HISTORY_INTERVAL_SECONDS", 30)
    RETENTION_DAYS = _env_int("RETENTION_DAYS", 30)
    HISTORY_POINTS = 180  # 圖表最多約 180 個點
    HISTORY_HOURS_CHOICES = (1, 24, 168, 720)

    # ---- 告警 ----
    RESOLVE_HOLD_SECONDS = _env_int("RESOLVE_HOLD_SECONDS", 60)  # 回到解除門檻後需維持多久才算恢復
    RENOTIFY_MINUTES = _env_int("RENOTIFY_MINUTES", 30)          # critical 未確認時重複通知間隔
    SENSOR_FAULT_SECONDS = _env_int("SENSOR_FAULT_SECONDS", 300)  # 溫濕度連續缺值多久視為感測器異常

    # ---- 通知 ----
    TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
    TELEGRAM_CHAT_ID = os.environ.get("TELEGRAM_CHAT_ID", "")
    NOTIFY_TIMEOUT_SECONDS = 8

    # ---- 背景工作 ----
    JOBS_ENABLED = _env_bool("JOBS_ENABLED", True)
    PRESENCE_SWEEP_SECONDS = 10
    RETENTION_SWEEP_SECONDS = 3600

    # ---- DEMO 溫室（逗號分隔的溫室 ID；其中的模擬節點由伺服器自動產生資料，設為空字串關閉）----
    DEMO_GREENHOUSES = os.environ.get("DEMO_GREENHOUSES", "gh-b")

    TESTING = False


class TestConfig(Config):
    TESTING = True
    SECRET_KEY = "test-secret"
    ADMIN_USERNAME = "admin"
    ADMIN_PASSWORD = "test-password"
    JOBS_ENABLED = False
    DEMO_GREENHOUSES = ""
    TELEGRAM_BOT_TOKEN = ""
    TELEGRAM_CHAT_ID = ""
    FRONTEND_DIST = ""  # 由測試自行指定
