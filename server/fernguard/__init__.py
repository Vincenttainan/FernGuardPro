"""FernGuard Pro 後端。使用 create_app() 建立 Flask 應用。"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

# 必須在匯入 config 之前載入 .env，Config 的類別屬性才會讀到環境變數
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from flask import Flask  # noqa: E402

from .config import Config  # noqa: E402
from .extensions import SessionLocal, create_all, db_session, init_engine, login_manager  # noqa: E402


def create_app(config_object: Any = Config, overrides: dict[str, Any] | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_object)
    if overrides:
        app.config.update(overrides)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    # ---- 資料庫 ----
    init_engine(app.config["SQLITE_PATH"])
    create_all()

    from .services.auth import ensure_admin
    from .services.devices import seed_builtin_profiles

    with db_session() as session:
        seed_builtin_profiles(session)
        ensure_admin(session, app.config["ADMIN_USERNAME"], app.config["ADMIN_PASSWORD"])

    @app.teardown_appcontext
    def _remove_session(_exc: BaseException | None) -> None:
        SessionLocal.remove()

    # ---- 登入 ----
    from .api.common import fail
    from .extensions import db
    from .repositories import devices as device_repo

    login_manager.init_app(app)

    @login_manager.user_loader
    def _load_user(user_id: str):
        try:
            return device_repo.get_user(db(), int(user_id))
        except (TypeError, ValueError):
            return None

    @login_manager.unauthorized_handler
    def _unauthorized():
        return fail(401, "UNAUTHORIZED", "請先登入")

    # ---- 通知 ----
    from .services.notify import notifications

    notifications.configure(app.config)

    # ---- 路由 ----
    from .api import auth_api, device_api, legacy, plant_photos, plant_upload, web_api
    from .api.common import register_error_handlers
    from . import spa

    register_error_handlers(app)
    app.register_blueprint(auth_api.bp)
    app.register_blueprint(device_api.bp)
    app.register_blueprint(web_api.bp)
    app.register_blueprint(plant_upload.bp)
    app.register_blueprint(plant_photos.bp)
    if app.config["ENABLE_LEGACY_API"]:
        app.register_blueprint(legacy.bp)
    app.register_blueprint(spa.bp)

    # ---- 背景工作 ----
    if app.config["JOBS_ENABLED"]:
        from . import demo_feeder, jobs

        jobs.start(app.config)
        demo_feeder.start(app.config)

    return app
