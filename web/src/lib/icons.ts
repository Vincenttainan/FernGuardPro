/**
 * 全站圖示對照表（Phosphor Icons，SVG）。元件一律從這裡取用，不直接寫 emoji，
 * 確保跨平台顯示一致、可隨主題色變化，並維持同一套筆畫風格。
 *
 * 粗細規則（同一層級只用一種）：
 * - 行內小圖示（狀態標籤、按鈕、連結）：bold，大小 1em，跟隨文字
 * - 數值卡片的大圖示：duotone
 */
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle,
  CircleDashed,
  Clock,
  Eye,
  Fan,
  Flask,
  Lightbulb,
  Plant,
  Shovel,
  Shower,
  Sun,
  Thermometer,
  Drop,
  Warning,
  WarningOctagon,
  WifiSlash,
  type Icon,
} from '@phosphor-icons/react';
import type { ActuatorKey, SensorKey } from '../api/types';

export type { Icon };

export const SENSOR_ICON: Record<SensorKey, Icon> = {
  temperature: Thermometer,
  humidity: Drop,
  light: Sun,
  soil: Shovel,
  tds: Flask,
};

/** 作物（溫室套用的作物設定檔） */
export const CROP_ICON: Icon = Plant;

export const ACTUATOR_ICON: Record<ActuatorKey, Icon> = {
  led: Lightbulb,
  fan: Fan,
  pump: Shower,
};

/** 狀態語意 → 圖示。status.ts 的 StatusDisplay.icon 使用這些名稱。 */
export const STATUS_ICON = {
  ok: CheckCircle,
  online: CheckCircle,
  stale: Clock,
  offline: WifiSlash,
  never: CircleDashed,
  warning: Warning,
  critical: WarningOctagon,
  firing: Bell,
  acknowledged: Eye,
  resolved: CheckCircle,
  low: ArrowDown,
  high: ArrowUp,
  unset: CircleDashed,
} as const satisfies Record<string, Icon>;

export type StatusIconName = keyof typeof STATUS_ICON;
