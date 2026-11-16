"""網頁登入（DEMO 階段只有一個管理員帳號，帳密來自 .env）。"""
from __future__ import annotations

import logging
from typing import Any, Optional

from sqlalchemy.orm import Session
from werkzeug.security import check_password_hash, generate_password_hash

from ..domain.errors import Unauthorized, ValidationError
from ..models import User
from ..repositories import devices as device_repo

log = logging.getLogger("fernguard.auth")


def ensure_admin(session: Session, username: str, password: str) -> None:
    """資料庫沒有任何使用者時，依 .env 建立管理員。"""
    if device_repo.count_users(session) > 0:
        return
    if password == "fernguard":
        log.warning("使用預設管理員密碼，請在 server/.env 設定 ADMIN_PASSWORD")
    session.add(User(username=username, password_hash=generate_password_hash(password)))
    session.flush()


def check_login(session: Session, raw: Any) -> User:
    if not isinstance(raw, dict):
        raise ValidationError("需要 JSON 物件")
    username = raw.get("username")
    password = raw.get("password")
    if not isinstance(username, str) or not isinstance(password, str) or not username or not password:
        raise ValidationError("請輸入帳號與密碼")
    user: Optional[User] = device_repo.get_user_by_name(session, username.strip())
    if user is None or not check_password_hash(user.password_hash, password):
        raise Unauthorized("帳號或密碼錯誤", code="INVALID_CREDENTIALS")
    return user
