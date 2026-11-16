/**
 * 3D 溫室場景的純邏輯：區域（苗床）排列、狀態色、切換判斷、時段。
 * 不依賴 three.js，可直接單元測試。座標單位為公尺感的「場景單位」，x 向右、z 朝向鏡頭。
 */
import type { OverviewDevice } from '../api/types';
import { nodeHealth, type Tone } from '../lib/status';

export const BED = { width: 2.6, depth: 1.5, height: 0.45, gapX: 1.1, gapZ: 1.6 } as const;
/** 每排最多幾個苗床 */
export const MAX_COLS = 3;
/** 相鄰溫室在切換動畫中的距離 */
export const SLIDE_DISTANCE = 34;

export interface ZoneSlot {
  x: number;
  z: number;
}

export interface GreenhouseLayout {
  /** 溫室外框（地基）寬、深、牆高、屋脊高度 */
  width: number;
  depth: number;
  wallHeight: number;
  ridgeHeight: number;
  cols: number;
  rows: number;
  slots: ZoneSlot[];
}

/** 依節點數量排列苗床：每排最多 3 個，最後一排置中。 */
export function layoutGreenhouse(count: number): GreenhouseLayout {
  const n = Math.max(1, count);
  const cols = Math.min(MAX_COLS, n);
  const rows = Math.ceil(n / cols);
  const pitchX = BED.width + BED.gapX;
  const pitchZ = BED.depth + BED.gapZ;
  const innerW = cols * BED.width + (cols - 1) * BED.gapX;
  const innerD = rows * BED.depth + (rows - 1) * BED.gapZ;

  const slots: ZoneSlot[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const inRow = row === rows - 1 ? count - row * cols : cols;
    const rowOffset = ((cols - inRow) * pitchX) / 2;
    slots.push({
      x: round(-innerW / 2 + BED.width / 2 + col * pitchX + rowOffset),
      z: round(-innerD / 2 + BED.depth / 2 + row * pitchZ),
    });
  }

  return {
    width: round(innerW + 2.6),
    depth: round(innerD + 3.0),
    wallHeight: 2.4,
    ridgeHeight: 3.5,
    cols,
    rows,
    slots,
  };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** 場景中的狀態色（發光材質用，比介面色更亮）。 */
export const TONE_COLOR: Record<Tone, string> = {
  good: '#3ddc84',
  warning: '#ffc23d',
  serious: '#ff8a4c',
  critical: '#ff4545',
  neutral: '#8d958f',
  info: '#5aa9ff',
};

export function deviceTone(device: OverviewDevice, hasCritical: boolean): Tone {
  return nodeHealth(device.presence, device.active_alerts, hasCritical).tone;
}

/** 環狀索引：最後一座的下一座回到第一座。 */
export function wrapIndex(i: number, n: number): number {
  if (n <= 0) return 0;
  return ((i % n) + n) % n;
}

export type SwipeIntent = 'next' | 'prev' | null;

/**
 * 拖曳結束時判斷是否切換溫室。
 * 依需求「右滑」＝下一座、「左滑」＝上一座；水平位移需超過門檻且大於垂直位移，
 * 或是快速甩動（速度 > 0.6 px/ms 且位移 > 30px）。
 */
export function swipeIntent(dx: number, dy: number, durationMs: number, threshold = 90): SwipeIntent {
  if (Math.abs(dx) <= Math.abs(dy)) return null;
  const velocity = Math.abs(dx) / Math.max(1, durationMs);
  const passed = Math.abs(dx) >= threshold || (velocity > 0.6 && Math.abs(dx) > 30);
  if (!passed) return null;
  return dx > 0 ? 'next' : 'prev';
}

/** 依作物決定植株上的花／果顏色（沒有則為 null）。 */
export function cropAccent(profileId: string | undefined | null): string | null {
  if (!profileId) return null;
  if (profileId.includes('straw')) return '#e8343f';
  if (profileId.includes('phalaen') || profileId.includes('orchid')) return '#f7a8d0';
  return null;
}

/** 土壤 ADC 讀值（越低越乾）→ 0（乾）~ 1（濕），用於土色。 */
export function soilWetness(raw: number | null | undefined): number {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return 0.5;
  return Math.min(1, Math.max(0, (raw - 600) / 2400));
}

export type DayPhase = 'day' | 'night';

/** 台灣時間 6:00–18:00 為白天。 */
export function dayPhaseAt(date: Date): DayPhase {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', hour: 'numeric', hour12: false }).format(
      date,
    ),
  );
  return hour >= 6 && hour < 18 ? 'day' : 'night';
}

/** 數值條（面板用）的正規化範圍 */
export const GAUGE_RANGE = {
  temperature: [0, 40],
  humidity: [0, 100],
  light: [0, 4095],
  soil: [0, 4095],
  tds: [0, 1500],
} as const;

export function gaugeRatio(value: number | null | undefined, range: readonly [number, number]): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, (value - range[0]) / (range[1] - range[0])));
}
