"""巡檢照片唯讀 API：清單、區域對應、原圖、縮圖。"""
import io
import json
from datetime import datetime

import pytest
from PIL import Image

from fernguard.extensions import db_session
from fernguard.models import Device


def make_jpeg(path, size=(800, 600)):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (40, 120, 60)).save(path, "JPEG")
    return path


@pytest.fixture
def upload_dir(app, tmp_path):
    directory = tmp_path / "uploads"
    app.config["UPLOAD_DIR"] = str(directory)
    return directory


@pytest.fixture
def plant_map(app, tmp_path):
    path = tmp_path / "plant_map.json"
    path.write_text(json.dumps({"1": "dev-full", "2": "dev-full", "9": "no-such-device"}), encoding="utf-8")
    app.config["PLANT_MAP_PATH"] = str(path)
    return path


def listing(client):
    r = client.get("/api/v1/plant-photos")
    assert r.status_code == 200, r.get_json()
    return {item["plant"]: item for item in r.get_json()["data"]["plants"]}


def test_lists_mapped_plants_even_without_photos(client, keys, upload_dir, plant_map):
    with db_session() as session:
        session.get(Device, "dev-full").zone = "A 區"
    plants = listing(client)
    assert plants["1"]["photos"] == []
    assert plants["1"]["device"] == {"id": "dev-full", "name": "全功能節點", "zone": "A 區",
                                      "greenhouse_id": "gh-a", "greenhouse_name": "測試溫室"}
    assert plants["9"]["device_id"] == "no-such-device" and plants["9"]["device"] is None


def test_photos_sorted_newest_first_with_time_from_filename(client, keys, upload_dir, plant_map):
    older = make_jpeg(upload_dir / "plant_1" / "plant_1_20261215_100000.jpg")
    make_jpeg(upload_dir / "plant_1" / "plant_1_20261216_080000.jpg")
    make_jpeg(upload_dir / "plant_1" / "plant_1_20261216_080000_1.jpg")
    (upload_dir / "plant_1" / "notes.txt").write_text("ignore me")
    (upload_dir / "plant_1" / "plant_2_20261216_080000.jpg").write_bytes(b"x")  # 別株的檔案不算
    photos = listing(client)["1"]["photos"]
    assert [p["name"] for p in photos] == ["plant_1_20261216_080000_1.jpg", "plant_1_20261216_080000.jpg",
                                          "plant_1_20261215_100000.jpg"]
    assert photos[-1]["taken_at"] == int(datetime(2026, 12, 15, 10, 0, 0).timestamp())
    assert photos[-1]["size"] == older.stat().st_size
    assert {p["source"] for p in photos} == {"manual"}  # 手動放入的照片不是自走車實拍


def test_car_folder_sets_source_and_is_servable(client, keys, upload_dir, plant_map):
    make_jpeg(upload_dir / "plant_1" / "plant_1_20261216_080000.jpg")
    make_jpeg(upload_dir / "car" / "plant_1_20261216_090000.jpg")
    make_jpeg(upload_dir / "car" / "plant_1_20261216_090000_1.jpg")
    photos = {p["name"]: p["source"] for p in listing(client)["1"]["photos"]}
    assert photos == {"plant_1_20261216_080000.jpg": "manual",
                      "plant_1_20261216_090000.jpg": "car",
                      "plant_1_20261216_090000_1.jpg": "car"}
    for name in photos:
        assert client.get(f"/api/v1/plant-photos/1/{name}").status_code == 200
        assert client.get(f"/api/v1/plant-photos/1/{name}/thumb").status_code == 200


def test_unmapped_plant_from_disk_goes_last_without_device(client, keys, upload_dir, plant_map):
    make_jpeg(upload_dir / "plant_7" / "plant_7_20261216_080000.jpg")
    make_jpeg(upload_dir / "car" / "plant_8_20261216_080000.jpg")
    order = [item["plant"] for item in client.get("/api/v1/plant-photos").get_json()["data"]["plants"]]
    # 有對應到區域的在前；沒有區域的（7、8 未登記、9 指到不存在的節點）排最後
    assert order == ["1", "2", "7", "8", "9"]
    assert listing(client)["7"]["device"] is None
    assert listing(client)["8"]["device"] is None


def test_broken_plant_map_does_not_break_listing(client, keys, upload_dir, plant_map):
    plant_map.write_text("{not json", encoding="utf-8")
    make_jpeg(upload_dir / "plant_3" / "plant_3_20261216_080000.jpg")
    plants = listing(client)
    assert list(plants) == ["3"] and plants["3"]["device"] is None


def test_empty_uploads_folder(client, keys, upload_dir, plant_map):
    assert sorted(listing(client)) == ["1", "2", "9"]


def test_original_and_thumbnail(client, keys, upload_dir, plant_map):
    source = make_jpeg(upload_dir / "plant_1" / "plant_1_20261216_080000.jpg")
    original = client.get("/api/v1/plant-photos/1/plant_1_20261216_080000.jpg")
    assert original.status_code == 200 and original.mimetype == "image/jpeg"
    assert original.data == source.read_bytes()

    thumb = client.get("/api/v1/plant-photos/1/plant_1_20261216_080000.jpg/thumb")
    assert thumb.status_code == 200 and thumb.mimetype == "image/jpeg"
    image = Image.open(io.BytesIO(thumb.data))
    assert max(image.size) == 480 and image.size == (480, 360)
    assert (upload_dir / ".thumbs" / "plant_1" / "plant_1_20261216_080000.jpg").is_file()
    assert sorted(listing(client)) == ["1", "2", "9"]  # .thumbs 不會被當成植物


@pytest.mark.parametrize("path", [
    "/api/v1/plant-photos/1/evil.jpg",
    "/api/v1/plant-photos/1/plant_2_20261216_080000.jpg",
    "/api/v1/plant-photos/1/..%2F..%2Fserver%2Fplant_map.json",
    "/api/v1/plant-photos/1/plant_1_20261216_080000.jpg/../../x",
    "/api/v1/plant-photos/1/plant_1_20261216_080000.jpg",  # 檔案不存在
    "/api/v1/plant-photos/bad.id/plant_bad.id_20261216_080000.jpg",
])
def test_unknown_or_unsafe_names_are_404(client, keys, upload_dir, plant_map, path):
    assert client.get(path).status_code == 404
    assert client.get(path + "/thumb").status_code == 404


def test_corrupt_jpeg_thumbnail_is_422(client, keys, upload_dir, plant_map):
    broken = upload_dir / "plant_1" / "plant_1_20261216_080000.jpg"
    broken.parent.mkdir(parents=True)
    broken.write_bytes(b"\xff\xd8\xff" + b"not really a jpeg")
    assert client.get("/api/v1/plant-photos/1/plant_1_20261216_080000.jpg/thumb").status_code == 422


def test_uploaded_photo_shows_up_in_listing(client, keys, upload_dir, plant_map):
    buffer = io.BytesIO()
    Image.new("RGB", (64, 48)).save(buffer, "JPEG")
    r = client.post("/api/v1/upload/2", data={"photo": (io.BytesIO(buffer.getvalue()), "x.jpg")},
                    content_type="multipart/form-data")
    assert r.status_code == 201
    path = r.get_json()["data"]["path"]
    assert path.startswith("car/")
    name = path.split("/")[-1]
    assert [(p["name"], p["source"]) for p in listing(client)["2"]["photos"]] == [(name, "car")]
    assert client.get(f"/api/v1/plant-photos/2/{name}/thumb").status_code == 200
