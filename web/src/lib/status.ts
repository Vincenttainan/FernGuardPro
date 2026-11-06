/**
 * 狀態 → 顏色、圖示、文字。顏色一定搭配圖示與文字，不單靠顏色傳達意義。
 * tone 對應 tokens.css 的 --status-* 變數。
 */
import type { AlertStatus, Presence, Severity } from '../api/types';

export type Tone = 'good' | 'warning' | 'serious' | 'critical' | 'neutral' | 'info';

export interface StatusDisplay {
  tone: Tone;
  icon: string;
  label: string;
}

export const PRESENCE_DISPLAY: Record<Presence, StatusDisplay> = {
  online: { tone: 'good', icon: '●', label: '在線' },
  stale: { tone: 'warning', icon: '◐', label: '資料延遲' },
  offline: { tone: 'critical', icon: '○', label: '離線' },
  never: { tone: 'neutral', icon: '○', label: '未曾上線' },
};

export const SEVERITY_DISPLAY: Record<Severity, StatusDisplay> = {
  critical: { tone: 'critical', icon: '⛔', label: '嚴重' },
  warning: { tone: 'serious', icon: '⚠', label: '注意' },
};

export const ALERT_STATUS_DISPLAY: Record<AlertStatus, StatusDisplay> = {
  firing: { tone: 'critical', icon: '🔔', label: '待處理' },
  acknowledged: { tone: 'warning', icon: '👁', label: '已確認' },
  resolved: { tone: 'good', icon: '✓', label: '已恢復' },
};

export function presenceDisplay(presence: Presence): StatusDisplay {
  return PRESENCE_DISPLAY[presence] ?? PRESENCE_DISPLAY.never;
}

/** 節點卡片整體狀態：離線 > 嚴重告警 > 一般告警 > 延遲 > 正常 */
export function nodeHealth(presence: Presence, activeAlerts: number, hasCritical = false): StatusDisplay {
  if (presence === 'offline') return { tone: 'critical', icon: '○', label: '離線' };
  if (presence === 'never') return PRESENCE_DISPLAY.never;
  if (activeAlerts > 0) {
    return hasCritical
      ? { tone: 'critical', icon: '⛔', label: `${activeAlerts} 則告警` }
      : { tone: 'serious', icon: '⚠', label: `${activeAlerts} 則告警` };
  }
  if (presence === 'stale') return PRESENCE_DISPLAY.stale;
  return { tone: 'good', icon: '●', label: '正常' };
}

/** 資料是否可信（online 才可信；stale 時數值變灰） */
export function isFresh(presence: Presence): boolean {
  return presence === 'online';
}
