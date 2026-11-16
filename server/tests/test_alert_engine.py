"""告警引擎狀態機：以 FakeClock 控制時間。蝴蝶蘭設定檔：溫度 > 30 持續 120 秒 → critical，解除門檻 29。"""
from conftest import post_telemetry

from fernguard.extensions import db_session
from fernguard.services.alert_engine import engine
from fernguard.services.notify import notifications


def hot(client, keys, temp, device="dev-full"):
    return post_telemetry(client, device, keys[device], temperature=temp)


def events(auth_client, status="all"):
    return auth_client.get(f"/api/v1/alerts?status={status}&device=dev-full").get_json()["data"]


def sweep(fake_clock):
    with db_session() as session:
        items = engine.sweep(session, fake_clock())
    notifications.dispatch(items)
    return items


def kinds():
    return [n.kind for n in notifications.sent]


def test_pending_then_firing_after_duration(client, keys, auth_client, fake_clock):
    hot(client, keys, 31)
    fake_clock.advance(60)
    hot(client, keys, 31.5)
    assert events(auth_client) == []          # 還在 pending
    fake_clock.advance(60)
    hot(client, keys, 32)
    fired = events(auth_client, "active")
    assert len(fired) == 1
    assert fired[0]["severity"] == "critical" and fired[0]["status"] == "firing"
    assert fired[0]["started_at"] == fake_clock() - 120
    assert "高於 30°C" in fired[0]["message"]
    assert kinds() == ["firing"]


def test_brief_spike_does_not_fire(client, keys, auth_client, fake_clock):
    hot(client, keys, 35)
    fake_clock.advance(60)
    hot(client, keys, 25)  # 回到正常 → pending 取消
    fake_clock.advance(90)
    hot(client, keys, 35)
    assert events(auth_client) == []


def test_hysteresis_and_resolve_hold(client, keys, auth_client, fake_clock):
    hot(client, keys, 31)
    fake_clock.advance(120)
    hot(client, keys, 31)
    assert len(events(auth_client, "active")) == 1
    fake_clock.advance(10)
    hot(client, keys, 29.5)  # 低於 30 但高於解除門檻 29 → 不解除
    fake_clock.advance(120)
    hot(client, keys, 29.5)
    assert len(events(auth_client, "active")) == 1
    hot(client, keys, 28.5)  # 進入解除門檻，開始計時
    fake_clock.advance(59)
    hot(client, keys, 28.5)
    assert len(events(auth_client, "active")) == 1
    fake_clock.advance(1)
    hot(client, keys, 28.4)
    assert events(auth_client, "active") == []
    resolved = events(auth_client, "resolved")[0]
    assert resolved["peak_value"] == 31 and resolved["resolved_at"] == fake_clock()
    assert kinds() == ["firing", "resolved"]


def test_ack_stops_renotify(client, keys, auth_client, fake_clock):
    hot(client, keys, 31)
    fake_clock.advance(120)
    hot(client, keys, 31)
    fake_clock.advance(30 * 60)
    hot(client, keys, 31)  # 裝置持續回報（避免觸發離線告警）
    sweep(fake_clock)
    assert kinds() == ["firing", "renotify"]
    event_id = events(auth_client, "active")[0]["id"]
    r = auth_client.post(f"/api/v1/alerts/{event_id}/ack")
    assert r.get_json()["data"]["status"] == "acknowledged"
    fake_clock.advance(60 * 60)
    hot(client, keys, 31)
    sweep(fake_clock)
    assert kinds() == ["firing", "renotify"]  # 確認後不再重複通知


def test_offline_detection_and_recovery(client, keys, auth_client, fake_clock):
    post_telemetry(client, "dev-full", keys["dev-full"])
    fake_clock.advance(60)
    sweep(fake_clock)
    assert events(auth_client) == []          # 剛好 60 秒，尚未超過
    fake_clock.advance(1)
    sweep(fake_clock)
    active = events(auth_client, "active")
    assert len(active) == 1 and active[0]["metric"] == "offline" and active[0]["severity"] == "critical"
    post_telemetry(client, "dev-full", keys["dev-full"])
    assert events(auth_client, "active") == []
    assert kinds() == ["firing", "resolved"]


def test_never_seen_device_is_not_offline(client, keys, auth_client, fake_clock):
    fake_clock.advance(3600)
    assert sweep(fake_clock) == []


def test_sensor_fault(client, keys, auth_client, fake_clock):
    for _ in range(31):  # 5 分鐘以上溫度缺值，但裝置持續上線
        post_telemetry(client, "dev-full", keys["dev-full"], temperature=None)
        fake_clock.advance(10)
    post_telemetry(client, "dev-full", keys["dev-full"], temperature=None)
    sweep(fake_clock)
    active = events(auth_client, "active")
    assert [e["metric"] for e in active] == ["sensor_fault"]
    post_telemetry(client, "dev-full", keys["dev-full"], temperature=25)
    assert events(auth_client, "active") == []


def test_disabled_rule_resolves_event(client, keys, auth_client, fake_clock):
    hot(client, keys, 31)
    fake_clock.advance(120)
    hot(client, keys, 31)
    rules = auth_client.get("/api/v1/greenhouses/gh-a/alert-rules").get_json()["data"]
    for rule in rules:
        if rule["metric"] == "temperature":
            rule["enabled"] = False
    auth_client.put("/api/v1/greenhouses/gh-a/alert-rules", json={"rules": rules})
    hot(client, keys, 31)
    resolved = events(auth_client, "resolved")
    assert len(resolved) == 1 and "規則已移除或停用" in resolved[0]["message"]


def test_resolved_event_cannot_be_acked(client, keys, auth_client, fake_clock):
    post_telemetry(client, "dev-full", keys["dev-full"])
    fake_clock.advance(61)
    sweep(fake_clock)
    event_id = events(auth_client, "active")[0]["id"]
    post_telemetry(client, "dev-full", keys["dev-full"])
    r = auth_client.post(f"/api/v1/alerts/{event_id}/ack")
    assert r.status_code == 409


def test_history_includes_alert_periods(client, keys, auth_client, fake_clock):
    hot(client, keys, 31)
    fake_clock.advance(120)
    hot(client, keys, 31)
    data = auth_client.get("/api/v1/devices/dev-full/history?metric=temperature&hours=1").get_json()["data"]
    assert len(data["alert_periods"]) == 1 and data["alert_periods"][0]["end"] is None
