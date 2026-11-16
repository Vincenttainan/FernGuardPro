"""pytest 共用 fixture：每個測試使用 tmp_path 中獨立的 SQLite 檔案與可控制的時間。"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fernguard import clock, create_app  # noqa: E402
from fernguard.config import TestConfig  # noqa: E402
from fernguard.extensions import db_session  # noqa: E402
from fernguard.services import devices as device_service  # noqa: E402
from fernguard.services import settings as settings_service  # noqa: E402
from fernguard.services import telemetry as telemetry_service  # noqa: E402
from fernguard.services.alert_engine import engine as alert_engine  # noqa: E402

T0 = 1_800_000_000  # 固定的起始時間


class FakeClock:
    def __init__(self, start: int = T0):
        self.t = start

    def __call__(self) -> int:
        return self.t

    def advance(self, seconds: int) -> int:
        self.t += seconds
        return self.t


@pytest.fixture
def fake_clock(monkeypatch):
    fake = FakeClock()
    monkeypatch.setattr(clock, "now", fake)
    return fake


@pytest.fixture
def app(tmp_path, fake_clock):
    alert_engine.reset()
    telemetry_service.reset_history_cache()
    application = create_app(TestConfig, {
        "SQLITE_PATH": str(tmp_path / "test.db"),
        "FRONTEND_DIST": str(tmp_path / "dist"),
    })
    yield application
    alert_engine.reset()
    telemetry_service.reset_history_cache()


@pytest.fixture
def keys(app, fake_clock):
    """建立測試資料：gh-a（蝴蝶蘭）含 dev-full（全功能）與 dev-sensor（只有感測器）。"""
    out = {}
    with db_session() as session:
        gh = device_service.create_greenhouse(session, {"id": "gh-a", "name": "測試溫室"}, actor="test",
                                              now=fake_clock())
        settings_service.apply_profile(session, gh, "phalaenopsis", apply=True, actor="test", now=fake_clock())
        _, out["dev-full"] = device_service.create_device(session, {
            "id": "dev-full", "greenhouse_id": "gh-a", "name": "全功能節點"}, actor="test", now=fake_clock())
        _, out["dev-sensor"] = device_service.create_device(session, {
            "id": "dev-sensor", "greenhouse_id": "gh-a", "name": "感測節點",
            "capabilities": {"sensors": ["temperature", "humidity"], "actuators": []}}, actor="test", now=fake_clock())
        _, out["gh-a-01"] = device_service.create_device(session, {
            "id": "gh-a-01", "greenhouse_id": "gh-a", "name": "舊韌體節點"}, actor="test", now=fake_clock())
    return out


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def auth_client(app, keys):
    c = app.test_client()
    r = c.post("/api/v1/auth/login", json={"username": "admin", "password": "test-password"})
    assert r.status_code == 200, r.get_json()
    return c


GOOD_TELEMETRY = {
    "temperature": 25.3, "humidity": 60.1, "light_raw": 800, "soil_raw": 1200,
    "tds_raw": 300, "tds_voltage": 0.24, "tds_ppm": 120.5,
    "led_state": False, "fan_state": False, "pump_state": False,
    "control_mode": "AUTO", "pump_cycles": 0,
}


def post_telemetry(client, device_id, key, payload=None, **overrides):
    body = dict(payload or GOOD_TELEMETRY)
    body.update(overrides)
    return client.post(f"/api/v1/node/{device_id}/telemetry", json=body, headers={"X-Device-Key": key})
