import { describe, expect, it } from 'vitest';
import { niceScale } from './chart';

describe('niceScale', () => {
  it('產生整齊刻度並包含資料範圍', () => {
    const [min, max, ticks] = niceScale(18, 30);
    expect(min).toBeLessThan(18);
    expect(max).toBeGreaterThan(30);
    expect(ticks).toEqual([15, 20, 25, 30, 35]);
  });
  it('ADC 大範圍', () => {
    const [, , ticks] = niceScale(120, 2900);
    expect(ticks.every((t) => t % 500 === 0 || t % 1000 === 0)).toBe(true);
  });
  it('範圍為 0 時不會無限迴圈', () => {
    const [min, max, ticks] = niceScale(25, 25);
    expect(min).toBeLessThan(25);
    expect(max).toBeGreaterThan(25);
    expect(ticks.length).toBeLessThan(10);
  });
});
