"""手機拍照上傳：POST /api/v1/upload/<plant>

獨立功能：把手機上傳的照片統一存成 uploads/car/car_yyyyMMdd_HHmmss.jpg，
供網頁頂端的「Demo：自走車實拍」單株卡片展示。
原有路由提供單株 Demo 存圖。指定溫室的 /car/<greenhouse_id> 路由驗證裝置金鑰後也會保存辨識結果。
"""
from __future__ import annotations

import os
import re
from datetime import datetime
from pathlib import Path

from flask import Blueprint, current_app, request

from .. import clock
from ..config import PROJECT_DIR
from ..domain.errors import DomainError, ValidationError
from ..extensions import db
from ..services import plant_health
from ..services.devices import authenticate_device
from .common import ok

bp = Blueprint("plant_upload", __name__, url_prefix="/api/v1/upload")

MAX_PHOTO_BYTES = 8 * 1024 * 1024
PLANT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
JPEG_MAGIC = b"\xff\xd8\xff"


def upload_root() -> Path:
    raw = current_app.config.get("UPLOAD_DIR") or os.environ.get("UPLOAD_DIR")
    return Path(raw) if raw else PROJECT_DIR / "uploads"


def _unique_path(directory: Path, stamp: str) -> Path:
    """同一秒內重複上傳不覆蓋：加上 _1、_2…。"""
    for index in range(100):
        suffix = "" if index == 0 else f"_{index}"
        path = directory / f"car_{stamp}{suffix}.jpg"
        if not path.exists():
            return path
    raise DomainError("同一秒內上傳次數過多", "UPLOAD_CONFLICT", 409)


@bp.post("/<plant>")
@bp.post("/car/<greenhouse_id>", defaults={"plant": "car"})
def upload_photo(plant: str, greenhouse_id: str | None = None):
    if not PLANT_ID_PATTERN.fullmatch(plant):
        raise ValidationError("植物編號只允許英數、底線、連字號（最長 32 字元）")

    request.max_content_length = MAX_PHOTO_BYTES + 64 * 1024
    photo = request.files.get("photo")
    if photo is None:
        raise ValidationError("請用 multipart 欄位 photo 上傳照片")
    payload = photo.stream.read(MAX_PHOTO_BYTES + 1)
    if not payload:
        raise ValidationError("照片內容是空的")
    if len(payload) > MAX_PHOTO_BYTES:
        raise DomainError("照片須小於或等於 8 MiB", "PAYLOAD_TOO_LARGE", 413)
    if not payload.startswith(JPEG_MAGIC):
        raise ValidationError("照片必須是 JPEG")

    assessment = None
    if greenhouse_id is not None:
        session = db()
        filename = photo.filename or ""
        target = plant_health.patrol_target(session, greenhouse_id, filename)
        authenticate_device(session, target[1].id, request.headers.get("X-Device-Key"))
        assessment = plant_health.save_patrol_assessment(session, target, filename, payload, clock.now())

    root = upload_root().resolve()
    directory = (root / "car").resolve()
    if root not in directory.parents:
        raise ValidationError("上傳目錄不合法")
    directory.mkdir(parents=True, exist_ok=True)

    stamp = datetime.fromtimestamp(clock.now()).strftime("%Y%m%d_%H%M%S")
    path = _unique_path(directory, stamp)
    with open(path, "xb") as handle:
        handle.write(payload)

    current_app.logger.info("Plant photo saved: car/%s (%d bytes)", path.name, len(payload))
    result = {"plant": "car", "path": f"car/{path.name}", "size": len(payload)}
    if assessment is not None:
        session.commit()
        result["assessment"] = assessment
    return ok(result, 201)
