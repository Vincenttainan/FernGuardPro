"""DEMO 溫室資料產生器：補齊歷史、在線狀態、遠端控制、外部模擬器讓位。"""
from __future__ import annotations

from conftest import post_telemetry

from fernguard.config import Config
from fernguard.demo_feeder import (load_simulator, make_node_class, parse_greenhouses, prepare_node)
from fernguard.extensions import db_session
from fernguard.repositories import devices as device_repo
from fernguard.repositories import readings as reading_repo
from fernguard.services import devices as device_service
from fernguard.services.presence import ONLINE, presence

SENSORS = ["temperature", "humidity", "light", "soil", "tds"]


def _demo_device(fake_clock, device_id="gh-b-01", actuators=("led", "fan")):
    with db_session() as session:
        if device_repo.get_greenhouse(session, "gh-b") is None:
            device_service.create_greenhouse(session, {"id": "gh-b", "name": "DEMO 溫室"}, actor="test",
                                             now=fake_clock())
        _, key = device_service.create_device(session, {
            "id": device_id, "greenhouse_id": "gh-b", "name": "高架床", "is_simulated": True,
            "capabilities": {"sensors": SENSORS, "actuators": list(actuators)},
        }, actor="test", now=fake_clock())
    return key


def _node(fake_clock, device_id="gh-b-01", actuators=("led", "fan")):
    node, added = prepare_node(make_node_class(load_simulator()), device_id,
                               {"name": "高架床", "sensors": SENSORS, "actuators": list(actuators)}, fake_clock())
    node.boot -= 60  # 跳過開機延遲
    return node, added


def test_parse_greenhouses():
    assert parse_greenhouses(" gh-b, gh-c ,,") == {"gh-b", "gh-c"}
    assert parse_greenhouses("") == set()


def test_backfill_fills_gap_until_now(app, fake_clock):
    _demo_device(fake_clock)
    node, added = _node(fake_clock)
    expected = min(7, Config.RETENTION_DAYS) * 86400 // 120
    assert expected - 5 <= added <= expected
    with db_session() as session:
        last = reading_repo.last_reading_ts(session, "gh-b-01")
    assert fake_clock() - last <= 150
    # 再準備一次不會重複補資料
    _, again = _node(fake_clock)
    assert again <= 1


def test_live_node_keeps_device_online(app, fake_clock):
    _demo_device(fake_clock)
    node, _ = _node(fake_clock)
    for _ in range(3):
        fake_clock.advance(2)
        node.step_environment()
        node.control_auto()
        node.post_data()
    with db_session() as session:
        device = device_repo.get_device(session, "gh-b-01")
        assert presence(device.last_seen_at, fake_clock()) == ONLINE
        assert device.latest.payload["temperature"] is not None
        assert device.firmware_version.startswith("sim-")


def test_manual_control_reaches_demo_node(app, fake_clock, auth_client):
    _demo_device(fake_clock)
    node, _ = _node(fake_clock)
    node.step_environment()
    node.post_data()
    r = auth_client.post("/api/v1/devices/gh-b-01/control", json={"mode": "MANUAL"})
    assert r.status_code == 200, r.get_json()
    r = auth_client.post("/api/v1/devices/gh-b-01/control", json={"fan": True})
    assert r.status_code == 200, r.get_json()
    node.poll_control()
    assert node.manual and node.fan
    fake_clock.advance(2)
    node.post_data()
    with db_session() as session:
        payload = device_repo.get_device(session, "gh-b-01").latest.payload
    assert payload["control_mode"] == "MANUAL" and payload["fan_state"] is True


def test_yields_to_external_simulator(app, fake_clock, client):
    key = _demo_device(fake_clock)
    node, _ = _node(fake_clock)
    node.step_environment()
    node.post_data()
    fake_clock.advance(2)
    assert post_telemetry(client, "gh-b-01", key, temperature=34.0).status_code == 200

    fake_clock.advance(2)
    node.post_data()
    assert node.yielded
    with db_session() as session:
        assert device_repo.get_device(session, "gh-b-01").latest.payload["temperature"] == 34.0

    fake_clock.advance(15)  # 外部模擬器停止上傳 → 內建資料接手
    node.post_data()
    assert not node.yielded
    with db_session() as session:
        assert device_repo.get_device(session, "gh-b-01").latest.payload["temperature"] != 34.0


def test_soil_stays_reasonable_without_pump(app, fake_clock):
    _demo_device(fake_clock, actuators=())
    node, _ = _node(fake_clock, actuators=())
    for _ in range(5000):  # 約 3 小時
        node.step_environment()
    assert abs(node.soil - node.climate["soil"]) < 300
