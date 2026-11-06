"""網頁端 API：登入、控制規則（409）、設定、告警規則、作物設定檔。"""
from conftest import post_telemetry

from fernguard.domain.limits import DEFAULT_CONTROL


def test_requires_login(client, keys):
    for path in ("/api/v1/overview", "/api/v1/devices", "/api/v1/alerts", "/api/v1/auth/me"):
        r = client.get(path)
        assert r.status_code == 401, path
        assert r.get_json()["error"]["code"] == "UNAUTHORIZED"


def test_login_logout(client, keys):
    bad = client.post("/api/v1/auth/login", json={"username": "admin", "password": "nope"})
    assert bad.status_code == 401
    good = client.post("/api/v1/auth/login", json={"username": "admin", "password": "test-password"})
    assert good.status_code == 200
    assert client.get("/api/v1/auth/me").get_json()["data"]["username"] == "admin"
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/auth/me").status_code == 401


def test_mutations_require_json(auth_client):
    r = auth_client.post("/api/v1/devices/dev-full/control", data="mode=MANUAL",
                         content_type="application/x-www-form-urlencoded")
    assert r.status_code == 400


class TestControlRules:
    def test_manual_rejected_when_stale(self, auth_client):
        r = auth_client.post("/api/v1/devices/dev-full/control", json={"mode": "MANUAL"})
        assert r.status_code == 409 and r.get_json()["error"]["code"] == "DEVICE_STALE"

    def test_actuator_requires_manual(self, auth_client, client, keys):
        post_telemetry(client, "dev-full", keys["dev-full"])
        r = auth_client.post("/api/v1/devices/dev-full/control", json={"fan": True})
        assert r.status_code == 409 and r.get_json()["error"]["code"] == "NOT_MANUAL"

    def test_manual_flow_and_pump_id(self, auth_client, client, keys):
        post_telemetry(client, "dev-full", keys["dev-full"])
        assert auth_client.post("/api/v1/devices/dev-full/control", json={"mode": "MANUAL"}).status_code == 200
        data = auth_client.post("/api/v1/devices/dev-full/control", json={"fan": True}).get_json()["data"]
        assert data["mode"] == "MANUAL" and data["fan"] is True
        for expected in (1, 2):
            data = auth_client.post("/api/v1/devices/dev-full/control", json={"pump": "trigger"}).get_json()["data"]
            assert data["pump_request_id"] == expected
        csv = client.get("/api/v1/node/dev-full/control", headers={"X-Device-Key": keys["dev-full"]})
        assert csv.get_data(as_text=True).startswith("MANUAL,0,1,2,")
        # 切回 AUTO 會關閉 LED／風扇，但 pump_request_id 不會倒退
        data = auth_client.post("/api/v1/devices/dev-full/control", json={"mode": "AUTO"}).get_json()["data"]
        assert (data["led"], data["fan"], data["pump_request_id"]) == (False, False, 2)

    def test_unsupported_actuator(self, auth_client, client, keys):
        post_telemetry(client, "dev-sensor", keys["dev-sensor"], {"temperature": 25.0, "humidity": 60.0})
        r = auth_client.post("/api/v1/devices/dev-sensor/control", json={"mode": "MANUAL"})
        assert r.status_code == 409 and r.get_json()["error"]["code"] == "UNSUPPORTED"

    def test_control_persists_across_app_restart(self, auth_client, client, keys, tmp_path):
        from fernguard import create_app
        from fernguard.config import TestConfig

        post_telemetry(client, "dev-full", keys["dev-full"])
        auth_client.post("/api/v1/devices/dev-full/control", json={"mode": "MANUAL"})
        auth_client.post("/api/v1/devices/dev-full/control", json={"pump": "trigger"})
        restarted = create_app(TestConfig, {"SQLITE_PATH": str(tmp_path / "test.db"), "FRONTEND_DIST": ""})
        r = restarted.test_client().get("/api/v1/node/dev-full/control", headers={"X-Device-Key": keys["dev-full"]})
        assert r.get_data(as_text=True).startswith("MANUAL,0,0,1,")


class TestSettings:
    def test_put_settings_and_csv(self, auth_client, client, keys):
        body = {**DEFAULT_CONTROL, "fan_on": 31.5, "fan_off": 29}
        r = auth_client.put("/api/v1/devices/dev-full/settings", json=body)
        assert r.status_code == 200
        csv = client.get("/api/v1/node/dev-full/control", headers={"X-Device-Key": keys["dev-full"]})
        assert ",31.5,29.0," in csv.get_data(as_text=True)

    def test_rejects_hard_limit(self, auth_client):
        r = auth_client.put("/api/v1/devices/dev-full/settings", json={**DEFAULT_CONTROL, "pump_duration": 5})
        assert r.status_code == 400


class TestAlertRules:
    def test_replace_rules(self, auth_client):
        rules = auth_client.get("/api/v1/greenhouses/gh-a/alert-rules").get_json()["data"]
        assert len(rules) == 8
        first = rules[0]
        first["threshold"] = first["threshold"] + 1 if first["operator"] == "gt" else first["threshold"]
        keep = [first, {"metric": "temperature", "operator": "gt", "threshold": 33, "clear_threshold": 32,
                        "duration_s": 0, "severity": "warning", "enabled": True, "device_id": "dev-full"}]
        r = auth_client.put("/api/v1/greenhouses/gh-a/alert-rules", json={"rules": keep})
        assert r.status_code == 200, r.get_json()
        assert len(r.get_json()["data"]) == 2

    def test_rejects_foreign_device(self, auth_client):
        r = auth_client.put("/api/v1/greenhouses/gh-a/alert-rules", json={"rules": [
            {"metric": "temperature", "operator": "gt", "threshold": 33, "device_id": "other"}]})
        assert r.status_code == 400

    def test_device_override_in_effective_rules(self, auth_client):
        rules = auth_client.get("/api/v1/greenhouses/gh-a/alert-rules").get_json()["data"]
        rules.append({"metric": "temperature", "operator": "gt", "threshold": 35, "clear_threshold": 34,
                      "duration_s": 0, "severity": "critical", "enabled": True, "device_id": "dev-full"})
        auth_client.put("/api/v1/greenhouses/gh-a/alert-rules", json={"rules": rules})
        effective = auth_client.get("/api/v1/devices/dev-full/alert-rules").get_json()["data"]
        temp_gt = [r for r in effective if r["metric"] == "temperature" and r["operator"] == "gt"]
        assert len(temp_gt) == 1 and temp_gt[0]["threshold"] == 35


class TestProfiles:
    def test_preview_does_not_write(self, auth_client):
        r = auth_client.post("/api/v1/greenhouses/gh-a/apply-profile", json={"profile_id": "strawberry"})
        data = r.get_json()["data"]
        assert data["applied"] is False and data["profile"]["name"] == "草莓"
        settings = auth_client.get("/api/v1/devices/dev-full/settings").get_json()["data"]
        assert settings["fan_on"] == 28.0  # 仍是蝴蝶蘭

    def test_apply(self, auth_client):
        r = auth_client.post("/api/v1/greenhouses/gh-a/apply-profile",
                             json={"profile_id": "strawberry", "preview": False})
        assert r.get_json()["data"]["applied"] is True
        assert auth_client.get("/api/v1/devices/dev-full/settings").get_json()["data"]["fan_on"] == 26.0
        gh = auth_client.get("/api/v1/greenhouses/gh-a").get_json()["data"]
        assert gh["crop_profile"]["id"] == "strawberry"


class TestDevices:
    def test_create_and_rotate_key(self, auth_client, client):
        r = auth_client.post("/api/v1/devices", json={"id": "new-node", "greenhouse_id": "gh-a", "name": "新節點"})
        assert r.status_code == 201
        key = r.get_json()["data"]["api_key"]
        assert post_telemetry(client, "new-node", key).status_code == 200
        new_key = auth_client.post("/api/v1/devices/new-node/rotate-key").get_json()["data"]["api_key"]
        assert post_telemetry(client, "new-node", key).status_code == 401
        assert post_telemetry(client, "new-node", new_key).status_code == 200

    def test_delete_greenhouse_only_when_empty(self, auth_client):
        assert auth_client.delete("/api/v1/greenhouses/gh-a").status_code == 409
        auth_client.post("/api/v1/greenhouses", json={"id": "gh-empty", "name": "空溫室"})
        assert auth_client.delete("/api/v1/greenhouses/gh-empty").status_code == 200

    def test_duplicate_id(self, auth_client):
        r = auth_client.post("/api/v1/devices", json={"id": "dev-full", "greenhouse_id": "gh-a", "name": "x"})
        assert r.status_code == 409


def test_overview_shape(auth_client, client, keys):
    post_telemetry(client, "dev-full", keys["dev-full"])
    data = auth_client.get("/api/v1/overview").get_json()["data"]
    assert data["kpi"]["devices_total"] == 3
    assert data["kpi"]["devices_online"] == 1
    devices = {d["id"]: d for d in data["greenhouses"][0]["devices"]}
    assert devices["dev-full"]["presence"] == "online"
    assert devices["dev-sensor"]["presence"] == "never"


def test_history_endpoint(auth_client, client, keys, fake_clock):
    for _ in range(5):
        post_telemetry(client, "dev-full", keys["dev-full"], temperature=20 + _)
        fake_clock.advance(31)
    data = auth_client.get("/api/v1/devices/dev-full/history?metric=temperature&hours=1").get_json()["data"]
    assert data["stats"]["count"] == 5
    assert data["stats"]["minimum"] == 20 and data["stats"]["maximum"] == 24
    assert 1 <= len(data["points"]) <= 5
    assert auth_client.get("/api/v1/devices/dev-full/history?metric=bogus").status_code == 400
    assert auth_client.get("/api/v1/devices/dev-full/history?hours=5").status_code == 400


def test_audit_records_commands(auth_client, client, keys):
    post_telemetry(client, "dev-full", keys["dev-full"])
    auth_client.post("/api/v1/devices/dev-full/control", json={"mode": "MANUAL"})
    entries = auth_client.get("/api/v1/audit?device=dev-full").get_json()["data"]
    assert entries[0]["action"] == "control.command" and entries[0]["actor"] == "admin"
