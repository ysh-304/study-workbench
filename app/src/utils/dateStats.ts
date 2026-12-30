import type { CheckinRecord, FocusSession } from '../types/models';

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

export function formatTimerSeconds(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationChinese(totalSec: number): string {
  const mins = Math.round(Math.max(0, totalSec) / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分钟`;
}

export function computeCheckinStreak(checkins: CheckinRecord[], todayKey: string): number {
  const set = new Set(checkins.map((c) => c.dateKey));
  let cursor = set.has(todayKey) ? todayKey : addDaysToKey(todayKey, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak++;
    cursor = addDaysToKey(cursor, -1);
  }
  return streak;
}

export function computeFocusStats(sessions: FocusSession[], todayKey: string) {
  const todaySessions = sessions.filter((s) => s.dateKey === todayKey);
  const todayEffectiveSec = todaySessions.reduce((acc, s) => acc + s.effectiveDurationSec, 0);
  const totalEffectiveSec = sessions.reduce((acc, s) => acc + s.effectiveDurationSec, 0);
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const totalCount = sessions.length;
  const completionRate = totalCount === 0 ? 100 : Math.round((completedCount / totalCount) * 100);
  const totalDistractions = sessions.reduce((acc, s) => acc + s.distractionCount, 0);
  return {
    todayEffectiveSec,
    totalEffectiveSec,
    completedCount,
    totalCount,
    completionRate,
    totalDistractions,
  };
}

export interface HeatmapCell {
  dateKey: string;
  minutes: number;
  checkedIn: boolean;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildHeatmapMatrix(
  sessions: FocusSession[],
  checkins: CheckinRecord[],
  weeks = 26,
  todayKey = getLocalDateKey(),
): HeatmapCell[][] {
  const minutesByDay = new Map<string, number>();
  for (const s of sessions) {
    const prev = minutesByDay.get(s.dateKey) ?? 0;
    minutesByDay.set(s.dateKey, prev + Math.round(s.effectiveDurationSec / 60));
  }
  const checkinSet = new Set(checkins.map((c) => c.dateKey));

  const [y, m, d] = todayKey.split('-').map(Number);
  const todayDate = new Date(y, (m || 1) - 1, d || 1);
  const dayOfWeek = todayDate.getDay();
  const totalDays = weeks * 7;
  const startOffset = -(totalDays - 1 - (6 - dayOfWeek));

  const grid: HeatmapCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatmapCell[] = [];
    for (let r = 0; r < 7; r++) {
      const idx = w * 7 + r;
      const dateKey = addDaysToKey(todayKey, startOffset + idx);
      const mins = minutesByDay.get(dateKey) ?? 0;
      const checkedIn = checkinSet.has(dateKey);
      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (mins >= 90) level = 4;
      else if (mins >= 55) level = 3;
      else if (mins >= 25) level = 2;
      else if (mins > 0 || checkedIn) level = 1;
      col.push({ dateKey, minutes: mins, checkedIn, level });
    }
    grid.push(col);
  }
  return grid;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface WeekDaySlot {
  label: string;
  dateKey: string;
  isToday: boolean;
}

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export function getCurrentWeekDays(todayKey: string): WeekDaySlot[] {
  const [y, m, d] = todayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = dt.getDay(); // 0 = Sun, 1 = Mon, ...
  const offsetFromMonday = (day + 6) % 7;
  const mondayKey = addDaysToKey(todayKey, -offsetFromMonday);

  return WEEKDAY_LABELS.map((label, idx) => {
    const dateKey = addDaysToKey(mondayKey, idx);
    return {
      label,
      dateKey,
      isToday: dateKey === todayKey,
    };
  });
}

export function computeFocusComparison(sessions: FocusSession[], todayKey: string) {
  const yesterdayKey = addDaysToKey(todayKey, -1);
  const yearStartKey = addDaysToKey(todayKey, -364);

  let todaySec = 0;
  let yesterdaySec = 0;
  let yearSec = 0;

  for (const s of sessions) {
    if (s.dateKey === todayKey) todaySec += s.effectiveDurationSec;
    if (s.dateKey === yesterdayKey) yesterdaySec += s.effectiveDurationSec;
    if (s.dateKey >= yearStartKey && s.dateKey <= todayKey) {
      yearSec += s.effectiveDurationSec;
    }
  }

  const todayMinutes = Math.round(todaySec / 60);
  const yesterdayMinutes = Math.round(yesterdaySec / 60);
  const totalYearHours = Math.round((yearSec / 3600) * 10) / 10;
  const deltaPercent =
    yesterdayMinutes > 0
      ? Math.round(((todayMinutes - yesterdayMinutes) / yesterdayMinutes) * 100)
      : null;

  return {
    todayMinutes,
    yesterdayMinutes,
    totalYearHours,
    deltaPercent,
  };
}
