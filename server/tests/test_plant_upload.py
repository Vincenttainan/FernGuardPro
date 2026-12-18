"""手機拍照上傳 API：只驗證檔案儲存行為，不涉及資料庫與辨識。"""
import io

import pytest

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200 + b"\xff\xd9"


@pytest.fixture
def upload_dir(app, tmp_path):
    directory = tmp_path / "uploads"
    app.config["UPLOAD_DIR"] = str(directory)
    return directory


def post_photo(client, plant, data=JPEG, field="photo"):
    return client.post(f"/api/v1/upload/{plant}",
                       data={field: (io.BytesIO(data), "whatever.jpg")},
                       content_type="multipart/form-data")


def test_upload_saves_into_car_folder(client, upload_dir):
    r = post_photo(client, "3")
    assert r.status_code == 201
    body = r.get_json()["data"]
    assert body["plant"] == "3" and body["size"] == len(JPEG)
    saved = upload_dir / body["path"]
    assert saved.parent.name == "car"
    assert saved.name.startswith("plant_3_") and saved.name.endswith(".jpg")
    assert saved.read_bytes() == JPEG


def test_same_second_uploads_do_not_overwrite(client, upload_dir):
    first = post_photo(client, "1").get_json()["data"]["path"]
    second = post_photo(client, "1").get_json()["data"]["path"]
    assert first != second
    assert len(list((upload_dir / "car").iterdir())) == 2


@pytest.mark.parametrize("plant", ["a.b", "bad id", "x" * 33, "..", "a%00b"])
def test_rejects_bad_plant_id(client, upload_dir, plant):
    assert post_photo(client, plant).status_code in (400, 404)
    assert not upload_dir.exists() or not any(upload_dir.iterdir())


def test_requires_photo_field(client, upload_dir):
    r = post_photo(client, "1", field="file")
    assert r.status_code == 400
    assert r.get_json()["error"]["code"] == "VALIDATION_ERROR" or r.get_json()["error"]["message"]


def test_rejects_non_jpeg_and_empty(client, upload_dir):
    assert post_photo(client, "1", data=b"GIF89a....").status_code == 400
    assert post_photo(client, "1", data=b"").status_code == 400


def test_rejects_oversized(client, upload_dir, monkeypatch):
    from fernguard.api import plant_upload

    monkeypatch.setattr(plant_upload, "MAX_PHOTO_BYTES", 1024)
    r = post_photo(client, "1", data=JPEG + b"\x00" * 2000)
    assert r.status_code == 413
    assert not upload_dir.exists() or not any(upload_dir.rglob("*.jpg"))
