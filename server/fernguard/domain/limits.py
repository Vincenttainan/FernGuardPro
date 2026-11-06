"""控制門檻範圍與告警指標定義。

CONTROL_LIMITS 必須與 ESP32 韌體 validSettings() 的硬限制一致，
前端 web/src/lib/limits.ts 也維護同一份數值（有測試檢查）。
"""
from __future__ import annotations

from dataclasses import dataclass

CONTROL_LIMITS: dict[str, tuple[float, float]] = {
    "light_on": (0, 4095),
    "light_off": (0, 4095),
    "fan_on": (-40, 80),
    "fan_off": (-40, 80),
    "soil_dry": (0, 4095),
    "pump_duration": (1, 2),       # 秒，硬上限 2 秒
    "pump_cooldown": (60, 3600),   # 秒，硬下限 60 秒
    "pump_max_cycles": (1, 3),     # 每次開機最多次數，硬上限 3
}
CONTROL_INTEGER_FIELDS = {"light_on", "light_off", "soil_dry", "pump_duration", "pump_cooldown", "pump_max_cycles"}

DEFAULT_CONTROL: dict[str, float] = {
    "light_on": 500, "light_off": 600,
    "fan_on": 30.0, "fan_off": 28.0,
    "soil_dry": 500, "pump_duration": 2,
    "pump_cooldown": 60, "pump_max_cycles": 3,
}

SENSORS = ("temperature", "humidity", "light", "soil", "tds")
ACTUATORS = ("led", "fan", "pump")


@dataclass(frozen=True)
class MetricSpec:
    key: str          # 告警規則中的 metric 名稱
    field: str | None  # telemetry／sensor_readings 的欄位
    label: str
    unit: str
    low: float
    high: float
    sensor: str | None  # 對應 capabilities.sensors


METRICS: dict[str, MetricSpec] = {
    "temperature": MetricSpec("temperature", "temperature", "空氣溫度", "°C", -40, 80, "temperature"),
    "humidity": MetricSpec("humidity", "humidity", "空氣濕度", "%", 0, 100, "humidity"),
    "light": MetricSpec("light", "light_raw", "環境光照", "ADC", 0, 4095, "light"),
    "soil": MetricSpec("soil", "soil_raw", "土壤濕度", "ADC", 0, 4095, "soil"),
    "tds": MetricSpec("tds", "tds_ppm", "TDS 水質（估算）", "ppm", 0, 5000, "tds"),
    "offline": MetricSpec("offline", None, "裝置離線", "秒", 20, 3600, None),
}
# 系統內建、不屬於任何規則的事件類型
SENSOR_FAULT_METRIC = "sensor_fault"

# 歷史圖表可查詢的欄位
HISTORY_FIELDS = {
    "temperature": "temperature",
    "humidity": "humidity",
    "light_raw": "light_raw",
    "soil_raw": "soil_raw",
    "tds_ppm": "tds_ppm",
}
FIELD_TO_METRIC = {spec.field: key for key, spec in METRICS.items() if spec.field}

TELEMETRY_NUMBERS = ("temperature", "humidity", "light_raw", "soil_raw", "tds_raw", "tds_voltage", "tds_ppm", "pump_cycles")
TELEMETRY_BOOLEANS = ("led_state", "fan_state", "pump_state")
TELEMETRY_INTEGERS = {"light_raw", "soil_raw", "tds_raw", "pump_cycles"}
