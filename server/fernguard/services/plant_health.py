"""Photo assessment against a configured baseline for one plant."""
from __future__ import annotations

from functools import lru_cache
from json import JSONDecodeError, loads
from io import BytesIO
from os import environ
from pathlib import Path

from flask import current_app
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError
from sqlalchemy import select, update
from sqlalchemy.orm import selectinload

from ..config import PROJECT_DIR
from ..domain.errors import Conflict, DomainError, NotFound, ValidationError
from ..models import PlantAssessment, PlantAssessmentHeatmap, PlantAssessmentPhoto

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 16_000_000
MODEL_ID = "mobilenet_v2-imagenet1k-v2"
PLANT_HEALTH_ASSETS = PROJECT_DIR / "assets" / "plant_health"


def decode(payload: bytes) -> Image.Image:
    if not payload or len(payload) > MAX_IMAGE_BYTES:
        raise ValidationError("照片須小於或等於 8 MiB")
    try:
        with Image.open(BytesIO(payload), formats=["JPEG", "PNG"]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise ValidationError("照片不可超過 1600 萬像素")
            return ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValidationError("照片必須是可讀取的 JPEG 或 PNG") from exc


def hsv_channels(image: Image.Image):
    import torch

    pixels = torch.frombuffer(bytearray(image.convert("HSV").tobytes()), dtype=torch.uint8)
    return pixels.reshape(image.height, image.width, 3).unbind(dim=2)


@lru_cache(maxsize=2)
def baseline(directory: str, weights_path: str):
    import torch
    from torch.nn import functional as F
    from torchvision.models import MobileNet_V2_Weights, mobilenet_v2

    files = sorted(p for p in Path(directory).iterdir()
                   if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    if not 3 <= len(files) <= 64:
        raise ValueError("基準目錄需要 3 至 64 張同株照片")

    model = mobilenet_v2(weights=None)
    model.load_state_dict(torch.load(weights_path, map_location="cpu", weights_only=True))
    model.eval()
    transform = MobileNet_V2_Weights.IMAGENET1K_V2.transforms()

    @torch.inference_mode()
    def embed(image: Image.Image):
        padded = image
        if image.width != image.height:
            size = max(image.size)
            padded = ImageOps.pad(image, (size, size), color=(124, 116, 104))
        features = model.features(transform(padded).unsqueeze(0))
        return F.normalize(features.mean(dim=(2, 3)), dim=1)[0]

    vectors = []
    normal_hues = []
    for path in files:
        image = decode(path.read_bytes())
        vectors.append(embed(image))
        thumb = ImageOps.contain(image, (256, 256), Image.Resampling.LANCZOS)
        hue, saturation, value = hsv_channels(thumb)
        green = (hue >= 44) & (hue <= 115) & (saturation >= 55) & (value >= 40)
        if int(green.sum()) >= 100:
            normal_hues.append(hue[green])
    vectors = torch.stack(vectors)
    # Keep a margin from the warm end of normal foliage. Cap the yellow band
    # so variations within green foliage cannot become highlights.
    yellow_limit = None
    if normal_hues:
        warm_edge = float(torch.quantile(torch.cat(normal_hues).float(), 0.05))
        yellow_limit = min(49.0, warm_edge - 12.0)
    distances = (1 - vectors @ vectors.T).clamp(0, 2)
    distances.fill_diagonal_(torch.inf)
    threshold = float(distances.min(dim=1).values.max())
    return embed, vectors, yellow_limit, threshold


def parse_roi(value) -> tuple[float, float, float, float] | None:
    if value is None:
        return None
    if (not isinstance(value, list) or len(value) != 4
            or any(type(coordinate) not in (int, float) or not 0 <= coordinate <= 1
                   for coordinate in value)):
        raise ValidationError("植株框需要四個介於 0 與 1 的座標")
    left, top, right, bottom = value
    if right - left < 0.1 or bottom - top < 0.1:
        raise ValidationError("植株框太小，請框住整株葉片")
    return float(left), float(top), float(right), float(bottom)


def render_heatmap(image: Image.Image, yellow_limit: float | None, roi=None) -> bytes | None:
    import torch

    if yellow_limit is None or yellow_limit < 25:
        return None
    preview = ImageOps.contain(image, (640, 640), Image.Resampling.LANCZOS)
    width, height = preview.size
    hue, saturation, value = hsv_channels(preview)
    candidates = (hue >= 25) & (hue <= yellow_limit) & (saturation >= 90) & (value >= 105)
    if roi is not None:
        left, top, right, bottom = roi
        xs = (torch.arange(width) + 0.5) / width
        ys = (torch.arange(height) + 0.5) / height
        candidates &= ((ys >= top) & (ys <= bottom))[:, None] & ((xs >= left) & (xs <= right))[None, :]

    strength = ((yellow_limit - hue.float()) * 8 + 45).clamp(45, 180)
    alpha = Image.frombytes("L", preview.size, (strength * candidates).byte().numpy().tobytes())
    connected = alpha.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.MaxFilter(7))
    alpha = ImageChops.darker(alpha, connected)
    # Suppress small color specks and matches that cover most of the frame.
    fraction = 1 - alpha.histogram()[0] / (width * height)
    if not 0.002 <= fraction <= 0.45:
        return None
    overlay = Image.new("RGBA", preview.size, (255, 65, 24))
    overlay.putalpha(alpha)
    buffer = BytesIO()
    Image.alpha_composite(preview.convert("RGBA"), overlay).convert("RGB").save(buffer, "PNG")
    return buffer.getvalue()


def assess(payload: bytes, approved: list[list[float]], roi=None) -> tuple[dict, list[float] | None]:
    image = decode(payload)
    gray = ImageOps.grayscale(ImageOps.contain(image, (256, 256)))
    stats = ImageStat.Stat(gray)
    if min(image.size) < 224 or stats.mean[0] < 25 or stats.mean[0] > 240 or stats.stddev[0] < 8:
        return {"status": "retake", "score": None, "threshold": None, "model": None}, None
    directory = (current_app.config.get("PLANT_HEALTH_BASELINE") or environ.get("PLANT_HEALTH_BASELINE")
                 or PLANT_HEALTH_ASSETS / "baseline")
    weights_path = (current_app.config.get("PLANT_HEALTH_WEIGHTS") or environ.get("PLANT_HEALTH_WEIGHTS")
                    or PLANT_HEALTH_ASSETS / "mobilenet_v2_imagenet1k_v2.pth")
    try:
        embed, vectors, yellow_limit, threshold = baseline(str(directory), str(weights_path))
        vector = embed(image)
        if approved:
            import torch

            vectors = torch.cat((vectors, vectors.new_tensor(approved)), dim=0)
        score = float((1 - vectors @ vector).clamp(0, 2).min())
    except (ImportError, OSError, ValueError, RuntimeError, ValidationError) as exc:
        current_app.logger.exception("Plant photo assessment failed")
        raise DomainError("無法載入植物辨識模型或基準照片", "PLANT_MODEL_UNAVAILABLE", 503) from exc
    result = {"status": "review" if score > threshold else "similar",
              "score": score, "threshold": threshold, "model": MODEL_ID}
    if score > threshold:
        configured_roi = current_app.config.get("PLANT_HEALTH_ROI") or environ.get("PLANT_HEALTH_ROI")
        if roi is None and configured_roi is not None:
            try:
                roi = parse_roi(loads(configured_roi) if isinstance(configured_roi, str) else configured_roi)
            except (JSONDecodeError, ValidationError) as exc:
                current_app.logger.warning("Invalid PLANT_HEALTH_ROI: %s", exc)
        result["heatmap_png"] = render_heatmap(image, yellow_limit, roi)
    return result, vector.tolist()


def view(item: PlantAssessment, has_heatmap: bool | None = None) -> dict:
    return {"id": item.id, "device_id": item.device_id, "assessed_at": item.assessed_at,
            "status": item.status, "score": item.score, "threshold": item.threshold, "model": item.model,
            "has_heatmap": item.heatmap is not None if has_heatmap is None else has_heatmap}


def save_assessment(session, device_id: str, payload: bytes, now: int, roi=None) -> dict:
    approved = approved_embeddings(session, device_id)
    result, embedding = assess(payload, approved) if roi is None else assess(payload, approved, roi)
    png = result.pop("heatmap_png", None)
    item = PlantAssessment(device_id=device_id, assessed_at=now, **result)
    session.add(item)
    session.flush()
    session.add(PlantAssessmentPhoto(assessment_id=item.id, payload=payload, embedding=embedding))
    if png is not None:
        session.add(PlantAssessmentHeatmap(assessment_id=item.id, png=png))
    return view(item, has_heatmap=png is not None)


def latest(session, device_id: str) -> PlantAssessment | None:
    return session.scalar(select(PlantAssessment).options(selectinload(PlantAssessment.heatmap))
                          .where(PlantAssessment.device_id == device_id)
                          .order_by(PlantAssessment.id.desc()).limit(1))

def recent(session, device_id: str) -> list[dict]:
    statement = (select(PlantAssessment).options(selectinload(PlantAssessment.heatmap))
                 .where(PlantAssessment.device_id == device_id)
                 .order_by(PlantAssessment.id.desc()).limit(3))
    return [view(item) for item in session.scalars(statement)]


def approved_photos(session, device_id: str) -> list[dict]:
    statement = (select(PlantAssessment, PlantAssessmentPhoto.approved_at, PlantAssessmentPhoto.approved_by)
                 .options(selectinload(PlantAssessment.heatmap))
                 .join(PlantAssessmentPhoto, PlantAssessmentPhoto.assessment_id == PlantAssessment.id)
                 .where(PlantAssessment.device_id == device_id,
                        PlantAssessmentPhoto.approved_at.is_not(None),
                        PlantAssessmentPhoto.embedding.is_not(None))
                 .order_by(PlantAssessmentPhoto.approved_at.desc(), PlantAssessment.id.desc()))
    return [{**view(item), "approved_at": approved_at, "approved_by": approved_by}
            for item, approved_at, approved_by in session.execute(statement)]


def remove_from_baseline(session, device_id: str, assessment_id: int) -> dict:
    photo = require_photo(session, device_id, assessment_id)
    session.execute(update(PlantAssessmentPhoto)
                    .where(PlantAssessmentPhoto.assessment_id == photo.assessment_id,
                           PlantAssessmentPhoto.approved_at.is_not(None))
                    .values(approved_at=None, approved_by=None))
    return {"id": assessment_id}


def approved_embeddings(session, device_id: str) -> list[list[float]]:
    statement = (select(PlantAssessmentPhoto.embedding)
                 .join(PlantAssessment, PlantAssessment.id == PlantAssessmentPhoto.assessment_id)
                 .where(PlantAssessment.device_id == device_id, PlantAssessment.model == MODEL_ID,
                        PlantAssessmentPhoto.approved_at.is_not(None),
                        PlantAssessmentPhoto.embedding.is_not(None))
                 .order_by(PlantAssessmentPhoto.approved_at.desc(), PlantAssessmentPhoto.assessment_id.desc())
                 .limit(64))
    return list(session.scalars(statement))


def pending(session, device_id: str) -> list[dict]:
    statement = (select(PlantAssessment).options(selectinload(PlantAssessment.heatmap))
                 .join(PlantAssessmentPhoto, PlantAssessmentPhoto.assessment_id == PlantAssessment.id)
                 .where(PlantAssessment.device_id == device_id,
                        PlantAssessmentPhoto.approved_at.is_(None),
                        PlantAssessmentPhoto.embedding.is_not(None))
                 .order_by(PlantAssessment.id.desc())
                 .limit(50))
    return [view(item) for item in session.scalars(statement)]


def require_heatmap(session, device_id: str, assessment_id: int) -> bytes:
    statement = (select(PlantAssessmentHeatmap.png)
                 .join(PlantAssessment, PlantAssessment.id == PlantAssessmentHeatmap.assessment_id)
                 .where(PlantAssessment.device_id == device_id, PlantAssessment.id == assessment_id))
    png = session.scalar(statement)
    if png is None:
        raise NotFound("找不到這筆照片的差異熱力圖")
    return png


def require_photo(session, device_id: str, assessment_id: int) -> PlantAssessmentPhoto:
    statement = (select(PlantAssessmentPhoto)
                 .join(PlantAssessment, PlantAssessment.id == PlantAssessmentPhoto.assessment_id)
                 .where(PlantAssessment.device_id == device_id, PlantAssessment.id == assessment_id))
    photo = session.scalar(statement)
    if photo is None:
        raise NotFound("找不到這筆照片")
    return photo


def approve(session, device_id: str, assessment_id: int, reviewer: str, now: int) -> dict:
    photo = require_photo(session, device_id, assessment_id)
    if photo.embedding is None:
        raise Conflict("無法使用這張照片建立基準，請重新拍攝")
    if photo.approved_at is None:
        session.execute(update(PlantAssessmentPhoto)
                        .where(PlantAssessmentPhoto.assessment_id == assessment_id,
                               PlantAssessmentPhoto.approved_at.is_(None))
                        .values(approved_at=now, approved_by=reviewer))
        session.refresh(photo)
    return {"id": assessment_id, "approved_at": photo.approved_at, "approved_by": photo.approved_by}
