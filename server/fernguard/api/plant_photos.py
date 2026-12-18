"""巡檢照片（唯讀）：列表、原圖、縮圖。與 plant_upload.py 共用 uploads/ 資料夾。

GET /api/v1/plant-photos                      各植物的照片清單（新到舊）＋所屬溫室／區域
                                              uploads/car/ 裡的照片統一歸為 plant="car"（source="car"）
GET /api/v1/plant-photos/<plant>/<name>       原圖
GET /api/v1/plant-photos/<plant>/<name>/thumb 縮圖（快取在 uploads/.thumbs/）
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
from datetime import datetime
from pathlib import Path

from flask import Blueprint, current_app, send_from_directory
from PIL import Image, ImageOps

from .. import clock
from ..config import SERVER_DIR
from ..domain.errors import DomainError, NotFound
from ..extensions import db
from ..repositories import devices as device_repo
from .common import ok
from .plant_upload import PLANT_ID_PATTERN, upload_root

bp = Blueprint("plant_photos", __name__, url_prefix="/api/v1/plant-photos")
log = logging.getLogger("fernguard.plant_photos")

THUMB_SIZE = 480
CACHE_SECONDS = 86400
STAMP = re.compile(r"_(\d{8}_\d{6})(?:_\d+)?\.jpg$", re.IGNORECASE)
SAFE_CAR_NAME = re.compile(r"^[A-Za-z0-9_-]+\.jpg$", re.IGNORECASE)


def load_plant_map() -> dict[str, str]:
    raw = current_app.config.get("PLANT_MAP_PATH") or os.environ.get("PLANT_MAP_PATH")
    path = Path(raw) if raw else SERVER_DIR / "plant_map.json"
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        log.warning("無法讀取 %s，視為沒有對應表", path)
        return {}
    if not isinstance(data, dict):
        log.warning("%s 必須是 JSON 物件（植物編號 → device_id）", path)
        return {}
    return {str(k): v for k, v in data.items()
            if PLANT_ID_PATTERN.fullmatch(str(k)) and isinstance(v, str) and v}


def taken_at(path: Path) -> int:
    match = STAMP.search(path.name)
    if match:
        try:
            return int(datetime.strptime(match.group(1), "%Y%m%d_%H%M%S").timestamp())
        except ValueError:
            pass
    return int(path.stat().st_mtime)


def photos_of(plant: str, directory: Path) -> list[dict]:
    prefix = f"plant_{plant}_"
    photos = [{"name": p.name, "taken_at": taken_at(p), "size": p.stat().st_size, "source": "manual"}
              for p in directory.iterdir()
              if p.is_file() and p.suffix.lower() == ".jpg" and p.name.startswith(prefix)]
    photos.sort(key=lambda item: (item["taken_at"], item["name"]), reverse=True)
    return photos


def car_photos(root: Path) -> list[dict]:
    car_dir = root / "car"
    if not car_dir.is_dir():
        return []
    photos = [{"name": p.name, "taken_at": taken_at(p), "size": p.stat().st_size, "source": "car"}
              for p in car_dir.iterdir()
              if p.is_file() and SAFE_CAR_NAME.fullmatch(p.name)]
    photos.sort(key=lambda item: (item["taken_at"], item["name"]), reverse=True)
    return photos


def _natural(plant: str) -> tuple[int, int, str]:
    return (0, int(plant), "") if plant.isdigit() else (1, 0, plant)


@bp.get("")
def list_photos():
    session = db()
    root = upload_root()
    plant_map = load_plant_map()
    plants = set(plant_map)
    if root.is_dir():
        plants |= {d.name[len("plant_"):] for d in root.iterdir()
                   if d.is_dir() and d.name.startswith("plant_")
                   and PLANT_ID_PATTERN.fullmatch(d.name[len("plant_"):])}

    devices: dict[str, dict | None] = {}
    entries = []
    for plant in plants:
        device_id = plant_map.get(plant)
        if device_id not in devices:
            device = device_repo.get_device(session, device_id) if device_id else None
            greenhouse = device.greenhouse if device else None
            devices[device_id] = None if device is None else {
                "id": device.id, "name": device.name, "zone": device.zone,
                "greenhouse_id": device.greenhouse_id,
                "greenhouse_name": greenhouse.name if greenhouse else "",
                "_order": greenhouse.sort_order if greenhouse else 0,
            }
        info = devices[device_id]
        directory = root / f"plant_{plant}"
        photos = photos_of(plant, directory) if directory.is_dir() else []
        view = None if info is None else {k: v for k, v in info.items() if k != "_order"}
        sort_key = ((0, info["_order"], info["greenhouse_id"], info["id"]) if info
                    else (1, 0, "", ""))
        entries.append((sort_key + _natural(plant),
                        {"plant": plant, "device_id": device_id, "device": view, "photos": photos}))
    entries.sort(key=lambda item: item[0])
    result = [entry for _, entry in entries]

    cars = car_photos(root) if root.is_dir() else []
    if cars:
        result.append({"plant": "car", "device_id": None, "device": None, "photos": cars})

    return ok({"generated_at": clock.now(), "plants": result})


def _resolve(plant: str, name: str) -> tuple[Path, Path, str]:
    root = upload_root()
    if plant == "car":
        if not SAFE_CAR_NAME.fullmatch(name):
            raise NotFound("找不到這張照片")
        directory = root / "car"
        path = directory / name
        if not path.is_file():
            raise NotFound("找不到這張照片")
        return directory, path, "car"

    pattern = rf"plant_{re.escape(plant)}_\d{{8}}_\d{{6}}(_\d+)?\.jpg"
    if not PLANT_ID_PATTERN.fullmatch(plant) or not re.fullmatch(pattern, name):
        raise NotFound("找不到這張照片")
    directory = root / f"plant_{plant}"
    path = directory / name
    if not path.is_file():
        raise NotFound("找不到這張照片")
    return directory, path, f"plant_{plant}"


def _make_thumbnail(source: Path, target: Path) -> None:
    try:
        with Image.open(source) as image:
            image.draft("RGB", (THUMB_SIZE * 2, THUMB_SIZE * 2))
            small = ImageOps.exif_transpose(image).convert("RGB")
    except (OSError, Image.DecompressionBombError) as exc:
        raise DomainError("無法產生縮圖，檔案可能已損毀", "THUMBNAIL_FAILED", 422) from exc
    small.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.Resampling.LANCZOS)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f"{target.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    small.save(temp, "JPEG", quality=80)
    os.replace(temp, target)


@bp.get("/<plant>/<name>")
def original(plant: str, name: str):
    directory, _, _ = _resolve(plant, name)
    return send_from_directory(directory.resolve(), name, mimetype="image/jpeg", max_age=CACHE_SECONDS)


@bp.get("/<plant>/<name>/thumb")
def thumbnail(plant: str, name: str):
    _, source, thumb_bucket = _resolve(plant, name)
    target = upload_root() / ".thumbs" / thumb_bucket / name
    if not target.is_file() or target.stat().st_mtime < source.stat().st_mtime:
        _make_thumbnail(source, target)
    return send_from_directory(target.parent.resolve(), name, mimetype="image/jpeg", max_age=CACHE_SECONDS)
