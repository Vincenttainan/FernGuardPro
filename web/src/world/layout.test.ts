import { describe, expect, it } from 'vitest';
import {
  BED,
  cropAccent,
  dayPhaseAt,
  gaugeRatio,
  layoutGreenhouse,
  soilWetness,
  swipeIntent,
  wrapIndex,
} from './layout';

describe('layoutGreenhouse', () => {
  it('每排最多 3 個苗床，最後一排置中', () => {
    const l = layoutGreenhouse(4);
    expect(l.cols).toBe(3);
    expect(l.rows).toBe(2);
    expect(l.slots).toHaveLength(4);
    // 第一排左右對稱
    expect(l.slots[0].x).toBeCloseTo(-l.slots[2].x);
    // 第二排只有一個 → 置中
    expect(l.slots[3].x).toBeCloseTo(0);
    expect(l.slots[3].z).toBeGreaterThan(l.slots[0].z);
  });

  it('苗床都在溫室範圍內且不重疊', () => {
    for (const n of [1, 2, 3, 5, 6, 9]) {
      const l = layoutGreenhouse(n);
      for (const s of l.slots) {
        expect(Math.abs(s.x) + BED.width / 2).toBeLessThan(l.width / 2);
        expect(Math.abs(s.z) + BED.depth / 2).toBeLessThan(l.depth / 2);
      }
      for (let i = 0; i < l.slots.length; i++) {
        for (let j = i + 1; j < l.slots.length; j++) {
          const a = l.slots[i];
          const b = l.slots[j];
          const apart = Math.abs(a.x - b.x) >= BED.width || Math.abs(a.z - b.z) >= BED.depth;
          expect(apart).toBe(true);
        }
      }
    }
  });

  it('沒有節點時仍有基本尺寸', () => {
    const l = layoutGreenhouse(0);
    expect(l.slots).toHaveLength(0);
    expect(l.width).toBeGreaterThan(0);
  });
});

describe('wrapIndex', () => {
  it('環狀索引', () => {
    expect(wrapIndex(3, 3)).toBe(0);
    expect(wrapIndex(-1, 3)).toBe(2);
    expect(wrapIndex(1, 0)).toBe(0);
  });
});

describe('swipeIntent', () => {
  it('右滑＝下一座、左滑＝上一座', () => {
    expect(swipeIntent(120, 10, 400)).toBe('next');
    expect(swipeIntent(-120, 10, 400)).toBe('prev');
  });
  it('位移不足或偏垂直不切換', () => {
    expect(swipeIntent(40, 0, 600)).toBeNull();
    expect(swipeIntent(120, 160, 400)).toBeNull();
  });
  it('快速甩動即使距離短也切換', () => {
    expect(swipeIntent(50, 0, 50)).toBe('next');
  });
});

describe('其他輔助函式', () => {
  it('作物花果顏色', () => {
    expect(cropAccent('strawberry')).not.toBeNull();
    expect(cropAccent('phalaenopsis')).not.toBeNull();
    expect(cropAccent('basil')).toBeNull();
    expect(cropAccent(null)).toBeNull();
  });
  it('土壤濕度與數值條範圍限制在 0–1', () => {
    expect(soilWetness(0)).toBe(0);
    expect(soilWetness(4095)).toBe(1);
    expect(soilWetness(null)).toBe(0.5);
    expect(gaugeRatio(50, [0, 40])).toBe(1);
    expect(gaugeRatio(null, [0, 40])).toBe(0);
    expect(gaugeRatio(20, [0, 40])).toBeCloseTo(0.5);
  });
  it('依台灣時間判斷日夜', () => {
    expect(dayPhaseAt(new Date('2026-11-06T04:00:00Z'))).toBe('day'); // 12:00
    expect(dayPhaseAt(new Date('2026-11-06T14:00:00Z'))).toBe('night'); // 22:00
  });
});
