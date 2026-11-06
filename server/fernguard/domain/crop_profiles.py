"""內建作物設定檔。

數值為「預設參考值」，實際使用前請依品種、栽培介質與在地經驗調整。
土壤與光照為 ESP32 ADC 原始值（未校正），只能做相對判斷。
"""
from __future__ import annotations

from typing import Any


def _rule(metric: str, operator: str, threshold: float, clear: float, duration_s: int, severity: str,
          enabled: bool = True) -> dict[str, Any]:
    return {
        "metric": metric, "operator": operator, "threshold": threshold, "clear_threshold": clear,
        "duration_s": duration_s, "severity": severity, "enabled": enabled,
    }


def _common_rules() -> list[dict[str, Any]]:
    return [
        _rule("soil", "lt", 300, 350, 300, "warning"),
        # 夜間光照本來就低，預設停用；需要時再到告警規則開啟
        _rule("light", "lt", 300, 350, 1800, "warning", enabled=False),
        _rule("offline", "gt", 60, 60, 0, "critical"),
    ]


BUILTIN_PROFILES: list[dict[str, Any]] = [
    {
        "id": "phalaenopsis",
        "name": "蝴蝶蘭",
        "description": "溫度 18～30°C、相對濕度 50～85%，對高溫與乾燥敏感。",
        "control_defaults": {
            "light_on": 500, "light_off": 600, "fan_on": 28.0, "fan_off": 26.0,
            "soil_dry": 500, "pump_duration": 2, "pump_cooldown": 60, "pump_max_cycles": 3,
        },
        "alert_defaults": [
            _rule("temperature", "gt", 30, 29, 120, "critical"),
            _rule("temperature", "lt", 18, 19, 120, "critical"),
            _rule("humidity", "gt", 85, 82, 300, "warning"),
            _rule("humidity", "lt", 50, 53, 300, "warning"),
            _rule("tds", "gt", 800, 750, 300, "warning"),
            *_common_rules(),
        ],
    },
    {
        "id": "strawberry",
        "name": "草莓",
        "description": "溫度 10～28°C、相對濕度 60～85%，高溫易影響著果。",
        "control_defaults": {
            "light_on": 500, "light_off": 600, "fan_on": 26.0, "fan_off": 24.0,
            "soil_dry": 550, "pump_duration": 2, "pump_cooldown": 60, "pump_max_cycles": 3,
        },
        "alert_defaults": [
            _rule("temperature", "gt", 28, 27, 120, "critical"),
            _rule("temperature", "lt", 10, 11, 120, "critical"),
            _rule("humidity", "gt", 85, 82, 300, "warning"),
            _rule("humidity", "lt", 60, 63, 300, "warning"),
            _rule("tds", "gt", 1200, 1150, 300, "warning"),
            *_common_rules(),
        ],
    },
    {
        "id": "basil",
        "name": "香草（羅勒）",
        "description": "溫度 15～32°C、相對濕度 40～80%，耐熱但怕低溫。",
        "control_defaults": {
            "light_on": 500, "light_off": 600, "fan_on": 30.0, "fan_off": 28.0,
            "soil_dry": 500, "pump_duration": 2, "pump_cooldown": 60, "pump_max_cycles": 3,
        },
        "alert_defaults": [
            _rule("temperature", "gt", 32, 31, 120, "critical"),
            _rule("temperature", "lt", 15, 16, 120, "critical"),
            _rule("humidity", "gt", 80, 77, 300, "warning"),
            _rule("humidity", "lt", 40, 43, 300, "warning"),
            _rule("tds", "gt", 1400, 1350, 300, "warning"),
            *_common_rules(),
        ],
    },
]
