/**
 * 控制門檻範圍，必須與後端 server/fernguard/domain/limits.py 的 CONTROL_LIMITS 一致
 * （以及 ESP32 韌體 validSettings() 的硬限制）。limits.test.ts 會檢查兩邊數值。
 */
import type { AlertMetric, AlertRule, ControlSettings } from '../api/types';

export const CONTROL_LIMITS: Record<keyof ControlSettings, readonly [number, number]> = {
  light_on: [0, 4095],
  light_off: [0, 4095],
  fan_on: [-40, 80],
  fan_off: [-40, 80],
  soil_dry: [0, 4095],
  pump_duration: [1, 2],
  pump_cooldown: [60, 3600],
  pump_max_cycles: [1, 3],
};

export const CONTROL_INTEGER_FIELDS: ReadonlySet<keyof ControlSettings> = new Set([
  'light_on',
  'light_off',
  'soil_dry',
  'pump_duration',
  'pump_cooldown',
  'pump_max_cycles',
]);

export const ALERT_METRIC_LIMITS: Record<AlertMetric, readonly [number, number]> = {
  temperature: [-40, 80],
  humidity: [0, 100],
  light: [0, 4095],
  soil: [0, 4095],
  tds: [0, 5000],
  offline: [20, 3600],
};

export interface FieldError {
  field: string;
  message: string;
}

/** 與後端 validate_control_settings 相同的規則，送出前先在前端檢查。 */
export function validateControlSettings(values: Record<string, unknown>): FieldError[] {
  const errors: FieldError[] = [];
  for (const [key, [low, high]] of Object.entries(CONTROL_LIMITS)) {
    const value = values[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push({ field: key, message: '請輸入有效數字' });
      continue;
    }
    if (value < low || value > high) {
      errors.push({ field: key, message: `必須在 ${low}～${high} 之間` });
      continue;
    }
    if (CONTROL_INTEGER_FIELDS.has(key as keyof ControlSettings) && !Number.isInteger(value)) {
      errors.push({ field: key, message: '必須是整數' });
    }
  }
  if (!errors.length) {
    const v = values as unknown as ControlSettings;
    if (v.light_on >= v.light_off) errors.push({ field: 'light_on', message: '開啟門檻必須小於關閉門檻' });
    if (v.fan_off >= v.fan_on) errors.push({ field: 'fan_off', message: '關閉溫度必須小於啟動溫度' });
  }
  return errors;
}

/** 前端檢查（後端會再驗證一次） */
export function validateRule(r: AlertRule): string | null {
  const [low, high] = ALERT_METRIC_LIMITS[r.metric];
  if (!Number.isFinite(r.threshold) || r.threshold < low || r.threshold > high)
    return `門檻需在 ${low}～${high} 之間`;
  if (r.metric !== 'offline') {
    if (!Number.isFinite(r.clear_threshold)) return '請輸入解除門檻';
    if (r.operator === 'gt' && r.clear_threshold > r.threshold) return '「高於」規則的解除門檻需 ≤ 觸發門檻';
    if (r.operator === 'lt' && r.clear_threshold < r.threshold) return '「低於」規則的解除門檻需 ≥ 觸發門檻';
  }
  if (!Number.isInteger(r.duration_s) || r.duration_s < 0 || r.duration_s > 3600)
    return '持續時間需為 0～3600 秒';
  return null;
}
