/**
 * API 回應型別。必須與後端 server/fernguard/services/views.py 及 docs/api.md 同步維護。
 * 時間欄位皆為 UTC epoch 秒。
 */

export type Presence = 'online' | 'stale' | 'offline' | 'never';
export type Severity = 'warning' | 'critical';
export type AlertStatus = 'firing' | 'acknowledged' | 'resolved';
export type Mode = 'AUTO' | 'MANUAL';
export type SensorKey = 'temperature' | 'humidity' | 'light' | 'soil' | 'tds';
export type ActuatorKey = 'led' | 'fan' | 'pump';
export type AlertMetric = SensorKey | 'offline';
export type HistoryMetric = 'temperature' | 'humidity' | 'light_raw' | 'soil_raw' | 'tds_ppm';

export interface Capabilities {
  sensors: SensorKey[];
  actuators: ActuatorKey[];
}

export interface LatestReading {
  ts: number;
  temperature: number | null;
  humidity: number | null;
  light_raw: number | null;
  soil_raw: number | null;
  tds_raw: number | null;
  tds_voltage: number | null;
  tds_ppm: number | null;
  led_state: boolean | null;
  fan_state: boolean | null;
  pump_state: boolean | null;
  control_mode: Mode | null;
  pump_cycles: number | null;
}

export interface Device {
  id: string;
  greenhouse_id: string;
  name: string;
  zone: string;
  capabilities: Capabilities;
  is_simulated: boolean;
  firmware_version: string | null;
  presence: Presence;
  last_seen_at: number | null;
  age_s: number | null;
  rssi: number | null;
  ip: string | null;
  uptime_s: number | null;
  latest: LatestReading | null;
  active_alerts: number;
}

export interface SparkPoint {
  ts: number;
  value: number;
}

export interface OverviewDevice extends Device {
  spark: SparkPoint[];
}

export interface CropProfileSummary {
  id: string;
  name: string;
  description: string;
}

export interface CropProfile extends CropProfileSummary {
  control_defaults: ControlSettings;
  alert_defaults: Omit<AlertRule, 'id' | 'greenhouse_id' | 'device_id'>[];
}

export interface Greenhouse {
  id: string;
  name: string;
  location: string;
  crop_profile: CropProfileSummary | null;
  device_ids: string[];
}

export interface GreenhouseDetail extends Greenhouse {
  devices: Device[];
}

export interface OverviewGreenhouse extends Greenhouse {
  devices: OverviewDevice[];
  active_alerts: number;
}

export interface AlertEvent {
  id: number;
  rule_id: number | null;
  device_id: string;
  device_name: string;
  greenhouse_id: string | null;
  greenhouse_name: string | null;
  metric: AlertMetric | 'sensor_fault';
  metric_label: string;
  unit: string;
  operator: 'gt' | 'lt';
  threshold: number;
  severity: Severity;
  status: AlertStatus;
  started_at: number;
  acknowledged_at: number | null;
  acknowledged_by: string | null;
  resolved_at: number | null;
  peak_value: number | null;
  last_value: number | null;
  message: string;
}

export interface Overview {
  generated_at: number;
  kpi: {
    devices_total: number;
    devices_online: number;
    alerts_active: number;
    alerts_critical: number;
    alerts_unacknowledged: number;
  };
  greenhouses: OverviewGreenhouse[];
  active_alerts: AlertEvent[];
}

export interface ControlSettings {
  light_on: number;
  light_off: number;
  fan_on: number;
  fan_off: number;
  soil_dry: number;
  pump_duration: number;
  pump_cooldown: number;
  pump_max_cycles: number;
}

export interface DeviceDetail extends Device {
  greenhouse_name: string;
  alerts: AlertEvent[];
  settings: ControlSettings;
}

export interface ControlState {
  device_id: string;
  mode: Mode;
  led: boolean;
  fan: boolean;
  pump_request_id: number;
  updated_at: number;
  updated_by: string | null;
  reported_mode: Mode | null;
  presence: Presence;
  actuators: ActuatorKey[];
}

export type ControlCommand = { mode: Mode } | { led: boolean } | { fan: boolean } | { pump: 'trigger' };

export interface AlertRule {
  id?: number;
  greenhouse_id?: string;
  device_id: string | null;
  metric: AlertMetric;
  operator: 'gt' | 'lt';
  threshold: number;
  clear_threshold: number;
  duration_s: number;
  severity: Severity;
  enabled: boolean;
}

export interface HistoryResponse {
  device_id: string;
  metric: HistoryMetric;
  hours: number;
  bucket_seconds: number;
  points: SparkPoint[];
  stats: { minimum: number | null; maximum: number | null; average: number | null; count: number };
  sample_interval_seconds: number;
  retention_days: number;
  alert_periods: { start: number; end: number | null; severity: Severity; event_id: number }[];
}

export interface ProfilePreview {
  profile: CropProfile;
  current_profile: CropProfileSummary | null;
  alert_rules: { before: AlertRule[]; after: AlertRule[] };
  control: { device_id: string; device_name: string; before: ControlSettings; after: ControlSettings }[];
  applied: boolean;
}

export interface AuditEntry {
  id: number;
  ts: number;
  actor: string;
  device_id: string | null;
  greenhouse_id: string | null;
  action: string;
  detail: Record<string, unknown>;
}

export interface NotificationChannel {
  name: string;
  label: string;
  configured: boolean;
}

export interface User {
  id: number;
  username: string;
}

export interface CreatedDevice {
  device: Device;
  api_key: string;
}

export interface PlantAssessment {
  id: number;
  device_id: string;
  assessed_at: number;
  status: 'similar' | 'review' | 'retake';
  score: number | null;
  threshold: number | null;
  model: string | null;
  has_heatmap: boolean;
}

export interface PatrolAssessment extends PlantAssessment {
  manually_confirmed: boolean;
  plant_id: string;
  filename: string;
  greenhouse_id: string;
  greenhouse_name: string;
}

export interface ApprovedPlantPhoto extends PlantAssessment {
  approved_at: number;
  approved_by: string | null;
}

/** 手機上傳的巡檢照片（GET /plant-photos） */
export interface PlantPhoto {
  name: string;
  /** 拍攝時間（epoch 秒，取自檔名） */
  taken_at: number;
  size: number;
  /** car＝手機上傳的自走車實拍（檔名結尾 _car）；manual＝手動放進資料夾的照片 */
  source: 'car' | 'manual';
}

export interface PlantPhotoDevice {
  id: string;
  name: string;
  zone: string;
  greenhouse_id: string;
  greenhouse_name: string;
}

export interface PlantPhotoGroup {
  plant: string;
  /** server/plant_map.json 登記的節點；null = 尚未指定區域 */
  device_id: string | null;
  device: PlantPhotoDevice | null;
  /** 新到舊 */
  photos: PlantPhoto[];
}

export interface PlantPhotoList {
  generated_at: number;
  plants: PlantPhotoGroup[];
}
