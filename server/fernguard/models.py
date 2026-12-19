"""SQLAlchemy 資料模型（實作計畫第 5 節）。

所有時間欄位都是 UTC epoch 秒（整數），前端顯示時再轉成 Asia/Taipei。
"""
from __future__ import annotations

from typing import Any, Optional

from flask_login import UserMixin
from sqlalchemy import JSON, Boolean, Float, ForeignKey, Index, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .extensions import Base


class CropProfile(Base):
    __tablename__ = "crop_profiles"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(Text, default="")
    control_defaults: Mapped[dict[str, Any]] = mapped_column(JSON)
    alert_defaults: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    builtin: Mapped[bool] = mapped_column(Boolean, default=True)


class Greenhouse(Base):
    __tablename__ = "greenhouses"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    location: Mapped[str] = mapped_column(String(120), default="")
    crop_profile_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("crop_profiles.id", ondelete="SET NULL"), nullable=True
    )
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[int] = mapped_column(Integer)

    crop_profile: Mapped[Optional[CropProfile]] = relationship()
    devices: Mapped[list["Device"]] = relationship(
        back_populates="greenhouse", order_by="Device.id", cascade="all, delete-orphan"
    )


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    greenhouse_id: Mapped[str] = mapped_column(ForeignKey("greenhouses.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    zone: Mapped[str] = mapped_column(String(80), default="")
    api_key_hash: Mapped[str] = mapped_column(String(64))
    capabilities: Mapped[dict[str, list[str]]] = mapped_column(JSON)
    firmware_version: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    last_seen_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    last_ip: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    last_rssi: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    uptime_s: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[int] = mapped_column(Integer)

    greenhouse: Mapped[Greenhouse] = relationship(back_populates="devices")
    latest: Mapped[Optional["DeviceLatest"]] = relationship(cascade="all, delete-orphan", uselist=False)
    control: Mapped[Optional["DeviceControl"]] = relationship(cascade="all, delete-orphan", uselist=False)
    settings: Mapped[Optional["DeviceSettings"]] = relationship(cascade="all, delete-orphan", uselist=False)


class PlantAssessment(Base):
    __tablename__ = "plant_assessments"
    __table_args__ = (Index("ix_plant_assessments_device_id_id", "device_id", "id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"))
    assessed_at: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))
    score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    threshold: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    model: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    heatmap: Mapped[Optional["PlantAssessmentHeatmap"]] = relationship(viewonly=True, uselist=False)


class PatrolAssessment(Base):
    __tablename__ = "patrol_assessments"

    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("plant_assessments.id", ondelete="CASCADE"), primary_key=True
    )
    plant_id: Mapped[str] = mapped_column(String(32))
    filename: Mapped[str] = mapped_column(String(255))


class PlantAssessmentHeatmap(Base):
    __tablename__ = "plant_assessment_heatmaps"

    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("plant_assessments.id", ondelete="CASCADE"), primary_key=True
    )
    png: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)


class PlantAssessmentPhoto(Base):
    __tablename__ = "plant_assessment_photos"

    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("plant_assessments.id", ondelete="CASCADE"), primary_key=True
    )
    payload: Mapped[bytes] = mapped_column(LargeBinary)
    embedding: Mapped[Optional[list[float]]] = mapped_column(JSON(none_as_null=True), nullable=True)
    approved_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    approved_by: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)


class DeviceLatest(Base):
    """每台裝置一列：最近一次回報（取代舊版記憶體中的 sensor_data）。"""

    __tablename__ = "device_latest"

    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), primary_key=True)
    ts: Mapped[int] = mapped_column(Integer)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON)


class DeviceControl(Base):
    """每台裝置一列：網頁下達的指令狀態（重啟後不會遺失）。"""

    __tablename__ = "device_control"

    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), default="AUTO")
    led: Mapped[bool] = mapped_column(Boolean, default=False)
    fan: Mapped[bool] = mapped_column(Boolean, default=False)
    pump_request_id: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[int] = mapped_column(Integer)
    updated_by: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)


class DeviceSettings(Base):
    """每台裝置一列：控制門檻（會下發到 ESP32）。欄位名稱與舊版 settings.json 相同。"""

    __tablename__ = "device_settings"

    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), primary_key=True)
    light_on: Mapped[int] = mapped_column(Integer)
    light_off: Mapped[int] = mapped_column(Integer)
    fan_on: Mapped[float] = mapped_column(Float)
    fan_off: Mapped[float] = mapped_column(Float)
    soil_dry: Mapped[int] = mapped_column(Integer)
    pump_duration: Mapped[int] = mapped_column(Integer)   # 秒
    pump_cooldown: Mapped[int] = mapped_column(Integer)   # 秒
    pump_max_cycles: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[int] = mapped_column(Integer)


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (Index("ix_sensor_readings_device_ts", "device_id", "ts"), Index("ix_sensor_readings_ts", "ts"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"))
    ts: Mapped[int] = mapped_column(Integer)
    temperature: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    humidity: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    light_raw: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    soil_raw: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tds_raw: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tds_voltage: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    tds_ppm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    led_state: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    fan_state: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    pump_state: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    control_mode: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    pump_cycles: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    greenhouse_id: Mapped[str] = mapped_column(ForeignKey("greenhouses.id", ondelete="CASCADE"), index=True)
    device_id: Mapped[Optional[str]] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), nullable=True)
    metric: Mapped[str] = mapped_column(String(20))
    operator: Mapped[str] = mapped_column(String(2))  # gt | lt
    threshold: Mapped[float] = mapped_column(Float)
    clear_threshold: Mapped[float] = mapped_column(Float)
    duration_s: Mapped[int] = mapped_column(Integer, default=0)
    severity: Mapped[str] = mapped_column(String(10), default="warning")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class AlertEvent(Base):
    """告警事件。metric／operator／threshold／severity 為觸發當下的快照，規則修改後仍能正確顯示。"""

    __tablename__ = "alert_events"
    __table_args__ = (Index("ix_alert_events_status", "status"), Index("ix_alert_events_device", "device_id", "started_at"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    rule_id: Mapped[Optional[int]] = mapped_column(ForeignKey("alert_rules.id", ondelete="SET NULL"), nullable=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"))
    metric: Mapped[str] = mapped_column(String(20))
    operator: Mapped[str] = mapped_column(String(2))
    threshold: Mapped[float] = mapped_column(Float)
    severity: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(14))  # firing | acknowledged | resolved
    started_at: Mapped[int] = mapped_column(Integer)
    acknowledged_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    resolved_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    peak_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    last_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    message: Mapped[str] = mapped_column(Text, default="")
    last_notified_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    device: Mapped[Device] = relationship()


class AuditLog(Base):
    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_log_device_ts", "device_id", "ts"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ts: Mapped[int] = mapped_column(Integer, index=True)
    actor: Mapped[str] = mapped_column(String(80))
    device_id: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    greenhouse_id: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class User(UserMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(80), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
