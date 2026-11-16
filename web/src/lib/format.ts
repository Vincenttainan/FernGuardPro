/** 數值、單位、時間的顯示格式。所有畫面都使用這裡的函式，確保一致。 */
import type { AlertMetric, HistoryMetric, SensorKey } from '../api/types';

export const TIME_ZONE = 'Asia/Taipei';

export function fmtNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export interface MetricMeta {
  label: string;
  unit: string;
  digits: number;
  note: string;
}

export const SENSOR_META: Record<SensorKey, MetricMeta & { field: HistoryMetric }> = {
  temperature: { label: '空氣溫度', unit: '°C', digits: 1, note: 'DHT22', field: 'temperature' },
  humidity: { label: '空氣濕度', unit: '%', digits: 0, note: 'DHT22 相對濕度', field: 'humidity' },
  light: { label: '環境光照', unit: 'ADC', digits: 0, note: 'Grove Light 原始讀值', field: 'light_raw' },
  soil: { label: '土壤濕度', unit: 'ADC', digits: 0, note: 'Keyes Moisture 原始讀值', field: 'soil_raw' },
  tds: { label: 'TDS 水質', unit: 'ppm', digits: 0, note: 'Gravity TDS・未校正估算值', field: 'tds_ppm' },
};

export const HISTORY_META: Record<
  HistoryMetric,
  MetricMeta & { sensor: SensorKey; alertMetric: AlertMetric }
> = {
  temperature: { ...SENSOR_META.temperature, sensor: 'temperature', alertMetric: 'temperature' },
  humidity: { ...SENSOR_META.humidity, sensor: 'humidity', alertMetric: 'humidity' },
  light_raw: { ...SENSOR_META.light, sensor: 'light', alertMetric: 'light' },
  soil_raw: { ...SENSOR_META.soil, sensor: 'soil', alertMetric: 'soil' },
  tds_ppm: { ...SENSOR_META.tds, label: 'TDS 水質（估算）', sensor: 'tds', alertMetric: 'tds' },
};

export const ALERT_METRIC_META: Record<AlertMetric, { label: string; unit: string }> = {
  temperature: { label: '空氣溫度', unit: '°C' },
  humidity: { label: '空氣濕度', unit: '%' },
  light: { label: '環境光照', unit: 'ADC' },
  soil: { label: '土壤濕度', unit: 'ADC' },
  tds: { label: 'TDS 水質', unit: 'ppm' },
  offline: { label: '裝置離線', unit: '秒' },
};

/**
 * 土壤乾濕的相對分級（ADC 未校正，只能做相對判斷）。
 * 與韌體相同：讀值低於 soil_dry 視為乾燥。
 */
export const SOIL_WET_MARGIN = 1200;

export function soilLevel(
  raw: number | null | undefined,
  soilDry: number,
): { label: string; tone: 'dry' | 'ok' | 'wet' } | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  if (raw < soilDry) return { label: '乾燥', tone: 'dry' };
  if (raw > soilDry + SOIL_WET_MARGIN) return { label: '濕潤', tone: 'wet' };
  return { label: '適中', tone: 'ok' };
}

const dateTimeFmt = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TIME_ZONE,
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const fullFmt = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
const timeFmt = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function fmtDateTime(epoch: number | null | undefined): string {
  return epoch ? dateTimeFmt.format(epoch * 1000) : '—';
}

export function fmtFull(epoch: number | null | undefined): string {
  return epoch ? fullFmt.format(epoch * 1000) : '—';
}

export function fmtTime(epoch: number | null | undefined): string {
  return epoch ? timeFmt.format(epoch * 1000) : '—';
}

/** 「3 秒前」「5 分鐘前」 */
export function fmtAgo(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '從未回報';
  if (seconds < 5) return '剛剛';
  if (seconds < 60) return `${Math.floor(seconds)} 秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分鐘前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小時前`;
  return `${Math.floor(seconds / 86400)} 天前`;
}

export function fmtDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} 秒`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} 分鐘`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m ? `${h} 小時 ${m} 分` : `${h} 小時`;
}
