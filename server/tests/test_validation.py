import pytest

from fernguard.domain.errors import ValidationError
from fernguard.domain.limits import DEFAULT_CONTROL
from fernguard.domain.validation import (
    validate_alert_rule,
    validate_control_command,
    validate_control_settings,
    validate_telemetry,
)


class TestTelemetry:
    def test_accepts_legacy_payload(self):
        data = validate_telemetry({"temperature": 25.3, "led_state": True, "control_mode": "AUTO"})
        assert data["temperature"] == 25.3 and data["led_state"] is True and data["_meta"] == {}

    def test_numbers_may_be_null(self):
        assert validate_telemetry({"temperature": None})["temperature"] is None

    @pytest.mark.parametrize("payload", [
        {"temperature": True},          # bool 不是數字
        {"temperature": "25"},
        {"temperature": float("nan")},
        {"led_state": 1},               # 數字不是 bool
        {"control_mode": "MAYBE"},
        {"unknown": 1},                 # 沒有可辨識欄位
        [],
    ])
    def test_rejects_bad_payload(self, payload):
        with pytest.raises(ValidationError):
            validate_telemetry(payload)

    def test_meta_fields(self):
        data = validate_telemetry({"temperature": 1, "fw": "1.1.0", "uptime_s": 10, "rssi": -60})
        assert data["_meta"] == {"fw": "1.1.0", "uptime_s": 10, "rssi": -60}
        with pytest.raises(ValidationError):
            validate_telemetry({"temperature": 1, "rssi": 5})


class TestControlSettings:
    def test_defaults_are_valid(self):
        assert validate_control_settings(dict(DEFAULT_CONTROL))["pump_duration"] == 2

    @pytest.mark.parametrize("override", [
        {"pump_duration": 3},       # 超過 2 秒硬上限
        {"pump_cooldown": 59},      # 低於 60 秒硬下限
        {"pump_max_cycles": 4},
        {"light_on": 700},          # 開啟門檻需小於關閉門檻
        {"fan_off": 31},            # 關閉溫度需小於啟動溫度
        {"soil_dry": 1.5},          # 整數欄位
        {"fan_on": True},
    ])
    def test_rejects_out_of_range(self, override):
        with pytest.raises(ValidationError):
            validate_control_settings({**DEFAULT_CONTROL, **override})

    def test_requires_complete_object(self):
        partial = dict(DEFAULT_CONTROL)
        partial.pop("soil_dry")
        with pytest.raises(ValidationError):
            validate_control_settings(partial)


class TestControlCommand:
    def test_pump_trigger_and_legacy_true(self):
        assert validate_control_command({"pump": "trigger"})["pump"] is True
        assert validate_control_command({"pump": True})["pump"] is True

    @pytest.mark.parametrize("body", [{}, {"led": 1}, {"mode": "OFF"}, {"pump": False}, {"x": 1}])
    def test_rejects(self, body):
        with pytest.raises(ValidationError):
            validate_control_command(body)


class TestAlertRule:
    def test_hysteresis_direction(self):
        ok = validate_alert_rule({"metric": "temperature", "operator": "gt", "threshold": 30, "clear_threshold": 29})
        assert ok["clear_threshold"] == 29
        with pytest.raises(ValidationError):
            validate_alert_rule({"metric": "temperature", "operator": "gt", "threshold": 30, "clear_threshold": 31})
        with pytest.raises(ValidationError):
            validate_alert_rule({"metric": "humidity", "operator": "lt", "threshold": 50, "clear_threshold": 45})

    def test_offline_forces_gt(self):
        rule = validate_alert_rule({"metric": "offline", "operator": "lt", "threshold": 60})
        assert rule["operator"] == "gt" and rule["clear_threshold"] == 60

    def test_range(self):
        with pytest.raises(ValidationError):
            validate_alert_rule({"metric": "humidity", "operator": "gt", "threshold": 120})
