import { describe, expect, it } from 'vitest';
import type { PlantPhotoGroup } from '../api/types';
import { dayLabel, freshness, groupByZone, latestCarCaptures } from './patrol';

// 2026-12-17 12:00（台北）
const NOW = Date.UTC(2026, 11, 17, 4, 0, 0) / 1000;

describe('freshness', () => {
  it('依距今時間分三段', () => {
    expect(freshness(300)).toMatchObject({ tone: 'good', label: '剛拍' });
    expect(freshness(6 * 3600)).toMatchObject({ tone: 'warning', label: '超過 6 小時' });
    expect(freshness(2 * 86400 + 5)).toMatchObject({ tone: 'critical', label: '超過 2 天未更新' });
  });
});

describe('dayLabel', () => {
  it('以台北日曆日計算今天、昨天與其他日期', () => {
    expect(dayLabel(NOW - 3600, NOW)).toBe('今天');
    expect(dayLabel(NOW - 86400, NOW)).toBe('昨天');
    expect(dayLabel(NOW - 2 * 86400, NOW)).toBe('12 月 15 日');
  });
  it('跨午夜：台北 00:30 拍的照片在 23:30 時仍算今天', () => {
    const lateNight = Date.UTC(2026, 11, 17, 15, 30, 0) / 1000; // 台北 12/17 23:30
    const justAfterMidnight = Date.UTC(2026, 11, 16, 16, 30, 0) / 1000; // 台北 12/17 00:30
    expect(dayLabel(justAfterMidnight, lateNight)).toBe('今天');
  });
});

function plant(id: string, deviceId: string | null): PlantPhotoGroup {
  return {
    plant: id,
    device_id: deviceId,
    device: deviceId
      ? {
          id: deviceId,
          name: '東側苗床',
          zone: 'A 區',
          greenhouse_id: 'gh-a',
          greenhouse_name: '蘭花一號溫室',
        }
      : null,
    photos: [],
  };
}

describe('groupByZone', () => {
  it('同一節點的植物放在一起，沒有區域的放進未指定區域', () => {
    const groups = groupByZone([plant('1', 'gh-a-01'), plant('2', 'gh-a-01'), plant('7', null)]);
    expect(groups.map((g) => [g.title, g.plants.map((p) => p.plant)])).toEqual([
      ['蘭花一號溫室・A 區', ['1', '2']],
      ['未指定區域', ['7']],
    ]);
    expect(groups[0].subtitle).toBe('東側苗床・gh-a-01');
  });
});

describe('latestCarCaptures', () => {
  const photo = (name: string, source: 'car' | 'manual', takenAt: number) => ({
    name,
    source,
    taken_at: takenAt,
    size: 1,
  });
  it('只挑出自走車實拍，每株取最新一張並統計張數', () => {
    const withCar: PlantPhotoGroup = {
      ...plant('1', 'gh-a-01'),
      photos: [photo('c2', 'car', 30), photo('m1', 'manual', 20), photo('c1', 'car', 10)],
    };
    const onlyManual: PlantPhotoGroup = { ...plant('2', 'gh-a-01'), photos: [photo('m2', 'manual', 5)] };
    const empty = plant('3', 'gh-a-02');
    const result = latestCarCaptures([withCar, onlyManual, empty]);
    expect(result).toHaveLength(1);
    expect(result[0].plant.plant).toBe('1');
    expect(result[0].photo.name).toBe('c2');
    expect(result[0].count).toBe(2);
  });
});
