"""登入／登出／目前使用者。"""
from __future__ import annotations

from flask import Blueprint
from flask_login import current_user, login_required, login_user, logout_user

from .. import clock
from ..extensions import db
from ..repositories import devices as device_repo
from ..services import auth as auth_service
from .common import json_body, ok

bp = Blueprint("auth_api", __name__, url_prefix="/api/v1/auth")


def _user_view(user):
    return {"id": user.id, "username": user.username}


@bp.post("/login")
def login():
    session = db()
    user = auth_service.check_login(session, json_body())
    login_user(user, remember=True)
    device_repo.add_audit(session, ts=clock.now(), actor=user.username, action="auth.login")
    session.commit()
    return ok(_user_view(user))


@bp.post("/logout")
def logout():
    logout_user()
    return ok({"logged_out": True})


@bp.get("/me")
@login_required
def me():
    return ok(_user_view(current_user))
