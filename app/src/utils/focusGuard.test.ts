import { describe, expect, it } from 'vitest';
import {
  computeMonotonicRemainingSec,
  filterInstalledApps,
  generateRandomPin,
  normalizeLockMotto,
  settleDistractionDuration,
  validateCustomPin,
  verifyLockPin,
} from './focusGuard';

describe('focusGuard utilities', () => {
  it('validates 4-6 digit numeric pin', () => {
    expect(validateCustomPin('1234').ok).toBe(true);
    expect(validateCustomPin('009911').ok).toBe(true);
    expect(validateCustomPin('123').ok).toBe(false);
    expect(validateCustomPin('1234567').ok).toBe(false);
    expect(validateCustomPin('12ab').ok).toBe(false);
  });

  it('generates valid random pin within clamped length', () => {
    expect(generateRandomPin(6)).toMatch(/^\d{6}$/);
    expect(generateRandomPin(2)).toMatch(/^\d{4}$/);
    expect(generateRandomPin(9)).toMatch(/^\d{6}$/);
  });

  it('verifies pin strictly', () => {
    expect(verifyLockPin('2580', '2580')).toBe(true);
    expect(verifyLockPin(' 2580 ', '2580')).toBe(true);
    expect(verifyLockPin('2581', '2580')).toBe(false);
    expect(verifyLockPin('', '')).toBe(false);
  });

  it('normalizes lock motto with fallback and max length', () => {
    expect(normalizeLockMotto('   ', '默认语', 60)).toBe('默认语');
    expect(normalizeLockMotto('坚持\n  专注', '默认语', 60)).toBe('坚持 专注');
    expect(normalizeLockMotto('一二三四五六七', '默认语', 4)).toBe('一二三四');
  });

  it('prefers native monotonic remaining ms over elapsed wall clock', () => {
    expect(computeMonotonicRemainingSec(1500, 1_490_000, 600_000)).toBe(600);
    expect(computeMonotonicRemainingSec(1500, 300_000, null)).toBe(1200);
    expect(computeMonotonicRemainingSec(0, 65_400, null)).toBe(65);
  });

  it('settles distraction duration based on grace seconds', () => {
    expect(settleDistractionDuration({ leftAtMs: 0, returnedAtMs: 12_000, graceSec: 15 })).toEqual({
      counted: false,
      awayMs: 12_000,
      distractionMs: 0,
    });
    expect(settleDistractionDuration({ leftAtMs: 0, returnedAtMs: 25_000, graceSec: 15 })).toEqual({
      counted: true,
      awayMs: 25_000,
      distractionMs: 25_000,
    });
  });

  it('filters installed apps by category and query', () => {
    const apps = [
      { packageName: 'com.eusoft.eudic', appName: '欧路词典', isSystemApp: false },
      { packageName: 'com.android.calculator2', appName: '计算器', isSystemApp: true },
    ];
    expect(filterInstalledApps(apps, '', 'user')).toHaveLength(1);
    expect(filterInstalledApps(apps, '', 'system')).toHaveLength(1);
    expect(filterInstalledApps(apps, 'eudic', 'all')).toHaveLength(1);
    expect(filterInstalledApps(apps, '词典', 'user')[0].appName).toBe('欧路词典');
  });
});
