/** 控制門檻表單欄位定義（節點頁、作物設定檔預覽共用）。 */
import type { ControlSettings } from '../api/types';

export interface FieldSpec {
  key: keyof ControlSettings;
  label: string;
  hint: string;
  step: number;
}

export const CONTROL_FIELDS: FieldSpec[] = [
  { key: 'light_on', label: '補光燈開啟門檻', hint: 'ADC，光照低於此值開燈', step: 1 },
  { key: 'light_off', label: '補光燈關閉門檻', hint: 'ADC，光照高於此值關燈', step: 1 },
  { key: 'fan_on', label: '風扇啟動溫度', hint: '°C', step: 0.1 },
  { key: 'fan_off', label: '風扇關閉溫度', hint: '°C', step: 0.1 },
  { key: 'soil_dry', label: '土壤乾燥門檻', hint: 'ADC，低於此值視為乾燥', step: 1 },
  { key: 'pump_duration', label: '單次水泵運轉時間', hint: '秒（1～2）', step: 1 },
  { key: 'pump_cooldown', label: '水泵冷卻時間', hint: '秒（≥ 60）', step: 1 },
  { key: 'pump_max_cycles', label: '每次開機最多澆水次數', hint: '次（1～3）', step: 1 },
];
