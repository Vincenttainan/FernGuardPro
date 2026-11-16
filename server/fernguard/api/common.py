"""API 共用工具：統一回應格式、錯誤處理、目前使用者。

成功：{"data": ...}
失敗：{"error": {"code": "...", "message": "..."}}
"""
from __future__ import annotations

import logging
from typing import Any

from flask import Blueprint, Flask, jsonify, request
from flask_login import current_user
from werkzeug.exceptions import HTTPException

from ..domain.errors import DomainError, ValidationError
from ..extensions import db

log = logging.getLogger("fernguard.api")


def ok(data: Any, status: int = 200):
    return jsonify({"data": data}), status


def fail(status: int, code: str, message: str):
    return jsonify({"error": {"code": code, "message": message}}), status


def json_body() -> Any:
    """寫入型請求必須是 application/json（搭配 SameSite cookie 防止跨站表單送出）。"""
    if not request.is_json:
        raise ValidationError("Content-Type 必須是 application/json", code="UNSUPPORTED_MEDIA_TYPE")
    body = request.get_json(silent=True)
    if body is None:
        raise ValidationError("JSON 格式錯誤")
    return body


def actor() -> str:
    return current_user.username if getattr(current_user, "is_authenticated", False) else "anonymous"


def commit() -> None:
    db().commit()


def register_error_handlers(app: Flask) -> None:
    @app.errorhandler(DomainError)
    def _domain_error(error: DomainError):
        db().rollback()
        return fail(error.status, error.code, error.message)

    @app.errorhandler(HTTPException)
    def _http_error(error: HTTPException):
        if request.path.startswith("/api/"):
            code = (error.name or "HTTP_ERROR").upper().replace(" ", "_")
            return fail(error.code or 500, code, error.description or error.name)
        return error

    @app.errorhandler(Exception)
    def _unexpected(error: Exception):
        db().rollback()
        log.exception("Unhandled error on %s", request.path)
        if request.path.startswith("/api/"):
            return fail(500, "INTERNAL_ERROR", "伺服器發生錯誤")
        return "Internal Server Error", 500


def int_arg(name: str, default: int, low: int, high: int) -> int:
    raw = request.args.get(name)
    if raw in (None, ""):
        return default
    try:
        value = int(raw)
    except ValueError as error:
        raise ValidationError(f"{name} 必須是整數") from error
    if not low <= value <= high:
        raise ValidationError(f"{name} 必須在 {low}～{high} 之間")
    return value


def make_blueprint(name: str, prefix: str) -> Blueprint:
    return Blueprint(name, __name__, url_prefix=prefix)
