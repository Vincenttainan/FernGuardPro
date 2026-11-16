"""裝置端 API 與舊韌體相容層。CSV 格式是與韌體 sscanf 對接的合約，必須逐欄檢查。"""
import re

from conftest import GOOD_TELEMETRY, post_telemetry

# 韌體：sscanf("%11[^,],%d,%d,%lu,%d,%d,%f,%f,%d,%lu,%lu,%d")
CSV_PATTERN = re.compile(r"^(AUTO|MANUAL),[01],[01],\d+,\d+,\d+,-?\d+(\.\d+)?,-?\d+(\.\d+)?,\d+,\d+,\d+,\d+\n$")


def test_telemetry_requires_valid_key(client, keys):
    assert post_telemetry(client, "dev-full", "wrong").status_code == 401
    assert post_telemetry(client, "nope", keys["dev-full"]).status_code == 401
    r = client.post("/api/v1/node/dev-full/telemetry", json=GOOD_TELEMETRY)
    assert r.status_code == 401
    assert r.get_json()["error"]["code"] == "INVALID_DEVICE_KEY"


def test_key_of_device_a_cannot_write_device_b(client, keys):
    assert post_telemetry(client, "dev-sensor", keys["dev-full"]).status_code == 401


def test_telemetry_ok_and_bad_payload(client, keys):
    assert post_telemetry(client, "dev-full", keys["dev-full"]).get_json() == {"status": "ok"}
    r = post_telemetry(client, "dev-full", keys["dev-full"], temperature="hot")
    assert r.status_code == 400


def test_control_csv_matches_firmware_contract(client, keys):
    r = client.get("/api/v1/node/dev-full/control", headers={"X-Device-Key": keys["dev-full"]})
    assert r.status_code == 200 and r.mimetype == "text/plain"
    body = r.get_data(as_text=True)
    assert CSV_PATTERN.match(body), body
    fields = body.strip().split(",")
    assert len(fields) == 12
    # 蝴蝶蘭設定檔：fan_on 28、fan_off 26；秒數轉成毫秒
    assert fields[:4] == ["AUTO", "0", "0", "0"]
    assert fields[6:8] == ["28.0", "26.0"]
    assert fields[9:] == ["2000", "60000", "3"]


def test_control_requires_key(client, keys):
    assert client.get("/api/v1/node/dev-full/control").status_code == 401


def test_legacy_routes_map_to_legacy_device(client, keys, auth_client):
    r = client.post("/sensor", json=GOOD_TELEMETRY)
    assert r.status_code == 200
    csv = client.get("/device-control").get_data(as_text=True)
    assert CSV_PATTERN.match(csv)
    latest = auth_client.get("/api/v1/devices/gh-a-01/latest").get_json()["data"]
    assert latest["presence"] == "online"
    assert latest["latest"]["temperature"] == 25.3


def test_history_saved_every_interval(client, keys, fake_clock):
    from fernguard.extensions import db_session
    from fernguard.repositories import readings

    for _ in range(10):  # 20 秒內 10 筆 → 只存 1 筆
        post_telemetry(client, "dev-full", keys["dev-full"])
        fake_clock.advance(2)
    fake_clock.advance(30)
    post_telemetry(client, "dev-full", keys["dev-full"])
    with db_session() as session:
        assert readings.count(session, "dev-full") == 2
