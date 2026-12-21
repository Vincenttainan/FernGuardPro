"""Plant photo upload and latest-assessment contract."""
from io import BytesIO

from PIL import Image

from fernguard.services import plant_health


def photo_file():
    image = Image.new("RGB", (480, 320), "forestgreen")
    image.paste("white", (240, 0, 480, 320))
    stream = BytesIO()
    image.save(stream, "JPEG")
    stream.seek(0)
    return stream, "plant.jpg"


def test_upload_and_read(client, auth_client, keys, monkeypatch):
    upload = "/api/v1/node/dev-full/plant-assessments"
    latest = "/api/v1/devices/dev-full/plant-assessments/latest"
    assessment = dict(status="review", score=0.3, threshold=0.2, model=plant_health.MODEL_ID)
    monkeypatch.setattr(plant_health, "assess", lambda payload, approved: (assessment, [1.0, 0.0]))
    assert client.post(upload, data={"photo": photo_file()}).status_code == 401
    assert client.get(latest).status_code == 401
    assert auth_client.get(latest).get_json()["data"] is None

    headers = {"X-Device-Key": keys["dev-full"]}
    assert client.post(upload, headers=headers).status_code == 400
    response = client.post(upload, data={"photo": photo_file()}, headers=headers)
    assert response.status_code == 201
    assert response.get_json()["data"]["status"] == "review"
    assert auth_client.get(latest).get_json() == response.get_json()


def test_missing_model_and_invalid_photo(app, client, keys, tmp_path):
    app.config["PLANT_HEALTH_WEIGHTS"] = str(tmp_path / "missing-weights.pth")
    upload = "/api/v1/node/dev-full/plant-assessments"
    headers = {"X-Device-Key": keys["dev-full"]}
    bad = client.post(upload, data={"photo": (BytesIO(b"invalid"), "fake.jpg")}, headers=headers)
    assert bad.status_code == 400
    missing = client.post(upload, data={"photo": photo_file()}, headers=headers)
    assert missing.status_code == 503
    assert missing.get_json()["error"]["code"] == "PLANT_MODEL_UNAVAILABLE"


def test_approval_affects_only_later_uploads(client, auth_client, keys, monkeypatch):
    upload = "/api/v1/node/dev-full/plant-assessments"
    web = "/api/v1/devices/dev-full/plant-assessments"
    headers = {"X-Device-Key": keys["dev-full"]}
    vector = [1.0, 0.0]

    def assess(payload, approved):
        return dict(status="similar" if approved else "review",
                    score=0.1 if approved else 0.3, threshold=0.2,
                    model=plant_health.MODEL_ID), vector

    monkeypatch.setattr(plant_health, "assess", assess)

    def post_photo():
        response = client.post(upload, data={"photo": photo_file()}, headers=headers)
        assert response.status_code == 201
        return response.get_json()["data"]

    first = post_photo()
    first_path = f"{web}/{first['id']}"
    assert first["status"] == "review"
    assert post_photo()["status"] == "review"
    assert client.get(first_path + "/photo").status_code == 401
    image = auth_client.get(first_path + "/photo")
    assert image.status_code == 200 and image.mimetype == "image/jpeg"
    assert image.data.startswith(bytes.fromhex("ffd8"))
    assert len(auth_client.get(web + "/pending").get_json()["data"]) == 2
    assert auth_client.post(first_path.replace("dev-full", "dev-sensor") + "/approve").status_code == 404

    approval = auth_client.post(first_path + "/approve")
    assert approval.status_code == 200
    assert auth_client.post(first_path + "/approve").get_json() == approval.get_json()
    remaining = auth_client.get(web + "/pending").get_json()["data"]
    assert len(remaining) == 1 and remaining[0]["status"] == "review"
    assert post_photo()["status"] == "similar"
