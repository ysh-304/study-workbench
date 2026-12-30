import { describe, expect, it } from 'vitest';
import type { FocusSession } from '../types/models';
import { computeFocusComparison, getCurrentWeekDays } from './dateStats';

describe('dateStats helpers', () => {
  it('computes Monday-to-Sunday week slots across month boundaries and Sundays', () => {
    // 2026-12-31 is Thursday
    const thuWeek = getCurrentWeekDays('2026-12-31');
    expect(thuWeek).toHaveLength(7);
    expect(thuWeek[0]).toEqual({ label: '一', dateKey: '2026-12-28', isToday: false });
    expect(thuWeek[3]).toEqual({ label: '四', dateKey: '2026-12-31', isToday: true });
    expect(thuWeek[6]).toEqual({ label: '日', dateKey: '2027-01-03', isToday: false });

    // 2027-01-03 is Sunday -> belongs to week starting 2026-12-28
    const sunWeek = getCurrentWeekDays('2027-01-03');
    expect(sunWeek[0].dateKey).toBe('2026-12-28');
    expect(sunWeek[6]).toEqual({ label: '日', dateKey: '2027-01-03', isToday: true });
  });

  it('computes comparison stats safely when yesterday is zero', () => {
    const empty = computeFocusComparison([], '2026-12-31');
    expect(empty).toEqual({
      todayMinutes: 0,
      yesterdayMinutes: 0,
      totalYearHours: 0,
      deltaPercent: null,
    });

    const mkSession = (id: string, dateKey: string, minutes: number): FocusSession => ({
      id,
      taskTitleSnapshot: 't',
      subjectId: 'other',
      dateKey,
      mode: 'pomodoro',
      targetDurationSec: minutes * 60,
      effectiveDurationSec: minutes * 60,
      startedAt: 0,
      endedAt: minutes * 60_000,
      pausedTotalSec: 0,
      strictMode: true,
      forceLock: false,
      distractionCount: 0,
      distractionTotalSec: 0,
      status: 'completed',
      createdAt: 0,
    });

    const sessions: FocusSession[] = [
      mkSession('s1', '2026-12-31', 90),
      mkSession('s2', '2026-12-30', 60),
      mkSession('s3', '2026-06-01', 30),
      // Outside 365-day window (2025-12-31 is 365 days before 2026-12-31)
      mkSession('s4', '2025-12-31', 120),
    ];

    const stats = computeFocusComparison(sessions, '2026-12-31');
    expect(stats.todayMinutes).toBe(90);
    expect(stats.yesterdayMinutes).toBe(60);
    expect(stats.deltaPercent).toBe(50);
    expect(stats.totalYearHours).toBe(3);
  });
});
