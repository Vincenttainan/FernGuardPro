import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AlertRule } from '../api/types';
import { CONTROL_LIMITS, validateControlSettings, validateRule } from './limits';

const DEFAULTS = {
  light_on: 500,
  light_off: 600,
  fan_on: 30,
  fan_off: 28,
  soil_dry: 500,
  pump_duration: 2,
  pump_cooldown: 60,
  pump_max_cycles: 3,
};

describe('CONTROL_LIMITS 與後端一致', () => {
  it('與 server/fernguard/domain/limits.py 相同', () => {
    const source = readFileSync(resolve(__dirname, '../../../server/fernguard/domain/limits.py'), 'utf-8');
    const block = source.slice(
      source.indexOf('CONTROL_LIMITS'),
      source.indexOf('}', source.indexOf('CONTROL_LIMITS')),
    );
    const backend: Record<string, [number, number]> = {};
    for (const m of block.matchAll(/"(\w+)":\s*\((-?\d+),\s*(-?\d+)\)/g)) {
      backend[m[1]] = [Number(m[2]), Number(m[3])];
    }
    expect(Object.keys(backend).length).toBe(8);
    expect(backend).toEqual(Object.fromEntries(Object.entries(CONTROL_LIMITS).map(([k, v]) => [k, [...v]])));
  });
});

describe('validateControlSettings', () => {
  it('預設值通過', () => {
    expect(validateControlSettings(DEFAULTS)).toEqual([]);
  });

  it.each([
    [{ pump_duration: 3 }, 'pump_duration'],
    [{ pump_cooldown: 30 }, 'pump_cooldown'],
    [{ pump_max_cycles: 1.5 }, 'pump_max_cycles'],
    [{ light_on: 700 }, 'light_on'],
    [{ fan_off: 31 }, 'fan_off'],
    [{ soil_dry: Number.NaN }, 'soil_dry'],
  ])('%o → %s 錯誤', (override, field) => {
    const errors = validateControlSettings({ ...DEFAULTS, ...override });
    expect(errors.map((e) => e.field)).toContain(field);
  });
});

describe('validateRule', () => {
  const base: AlertRule = {
    device_id: null,
    metric: 'temperature',
    operator: 'gt',
    threshold: 30,
    clear_threshold: 29,
    duration_s: 120,
    severity: 'critical',
    enabled: true,
  };

  it('合法規則', () => {
    expect(validateRule(base)).toBeNull();
  });

  it('遲滯方向錯誤', () => {
    expect(validateRule({ ...base, clear_threshold: 31 })).toMatch('解除門檻');
    expect(validateRule({ ...base, operator: 'lt', threshold: 18, clear_threshold: 17 })).toMatch('解除門檻');
  });

  it('超出範圍', () => {
    expect(validateRule({ ...base, metric: 'humidity', threshold: 120, clear_threshold: 110 })).toMatch(
      '0～100',
    );
  });
});
