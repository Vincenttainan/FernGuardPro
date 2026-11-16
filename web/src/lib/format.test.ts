import { describe, expect, it } from 'vitest';
import { fmtAgo, fmtDuration, fmtFull, fmtNumber, soilLevel } from './format';
import { isFresh, nodeHealth, presenceDisplay } from './status';

describe('fmtNumber', () => {
  it('小數位數', () => {
    expect(fmtNumber(25.345, 1)).toBe('25.3');
    expect(fmtNumber(800, 0)).toBe('800');
  });
  it('缺值顯示 —', () => {
    expect(fmtNumber(null)).toBe('—');
    expect(fmtNumber(undefined)).toBe('—');
    expect(fmtNumber(Number.NaN)).toBe('—');
  });
});

describe('時間', () => {
  it('以台灣時區顯示', () => {
    // 2026-01-01T00:00:00Z = 台灣 08:00
    expect(fmtFull(1767225600)).toContain('08:00:00');
  });
  it('fmtAgo', () => {
    expect(fmtAgo(null)).toBe('從未回報');
    expect(fmtAgo(2)).toBe('剛剛');
    expect(fmtAgo(45)).toBe('45 秒前');
    expect(fmtAgo(300)).toBe('5 分鐘前');
    expect(fmtAgo(7200)).toBe('2 小時前');
  });
  it('fmtDuration', () => {
    expect(fmtDuration(30)).toBe('30 秒');
    expect(fmtDuration(120)).toBe('2 分鐘');
    expect(fmtDuration(3900)).toBe('1 小時 5 分');
  });
});

describe('soilLevel', () => {
  it('低於 soil_dry 為乾燥（與韌體相同）', () => {
    expect(soilLevel(400, 500)?.tone).toBe('dry');
    expect(soilLevel(1000, 500)?.tone).toBe('ok');
    expect(soilLevel(2000, 500)?.tone).toBe('wet');
    expect(soilLevel(null, 500)).toBeNull();
  });
});

describe('status', () => {
  it('presence 對應圖示與文字（不只靠顏色）', () => {
    for (const p of ['online', 'stale', 'offline', 'never'] as const) {
      const d = presenceDisplay(p);
      expect(d.icon).not.toBe('');
      expect(d.label).not.toBe('');
    }
    expect(presenceDisplay('offline').tone).toBe('critical');
  });
  it('節點整體狀態優先順序：離線 > 嚴重告警 > 告警 > 延遲 > 正常', () => {
    expect(nodeHealth('offline', 3, true).label).toBe('離線');
    expect(nodeHealth('online', 2, true).tone).toBe('critical');
    expect(nodeHealth('online', 1, false).tone).toBe('serious');
    expect(nodeHealth('stale', 0).tone).toBe('warning');
    expect(nodeHealth('online', 0).tone).toBe('good');
  });
  it('只有 online 視為新鮮資料', () => {
    expect(isFresh('online')).toBe(true);
    expect(isFresh('stale')).toBe(false);
  });
});
