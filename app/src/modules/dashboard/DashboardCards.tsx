import type { ReactNode } from 'react';
import { Flame, Star, Timer } from 'lucide-react';
import type { CheckinRecord, FocusSession } from '../../types/models';
import { YearlyHeatmap } from '../checkin/YearlyHeatmap';

export function DashboardKpiFocusCard({
  focusTodayMinutes,
  focusDeltaText,
}: {
  focusTodayMinutes: number;
  focusDeltaText: string;
}) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col justify-between overflow-hidden p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-medium text-txt-muted">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Timer className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="truncate">今日专注</span>
      </div>
      <div className="wb-kpi-value mt-1 whitespace-nowrap font-bold tracking-tight text-txt tabular-nums">
        {focusTodayMinutes}{' '}
        <span className="text-xs font-semibold text-txt-secondary">分钟</span>
      </div>
      <div className="mt-1 truncate text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
        {focusDeltaText}
      </div>
    </section>
  );
}

export function DashboardKpiStreakCard({
  streak,
  streakSubText,
}: {
  streak: number;
  streakSubText: string;
}) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col justify-between overflow-hidden p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-medium text-txt-muted">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500 dark:text-amber-400">
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="truncate">连续打卡</span>
      </div>
      <div className="wb-kpi-value mt-1 whitespace-nowrap font-bold tracking-tight text-txt tabular-nums">
        {streak}{' '}
        <span className="text-xs font-semibold text-txt-secondary">天</span>
      </div>
      <div className="mt-1 truncate text-[11px] font-medium text-txt-muted">
        {streakSubText}
      </div>
    </section>
  );
}

export function DashboardHeatmapCard({
  focusTotalYearHours,
  focusTotalCount,
  focusCompletionRate,
  sessions,
  checkins,
  onOpenCheckinModule,
}: {
  focusTotalYearHours: number;
  focusTotalCount: number;
  focusCompletionRate: number;
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  onOpenCheckinModule: () => void;
}) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col justify-between gap-2.5 overflow-hidden p-4 md:p-5">
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-txt">学习热力图</h2>
          <p className="mt-0.5 truncate text-xs text-txt-muted tabular-nums">
            过去 12 个月专注统计 · 累计 {focusTotalYearHours} 小时
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
            <span>专注守约率 {focusTotalCount === 0 ? '—' : `${focusCompletionRate}%`}</span>
            {focusTotalCount > 0 && (
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
            )}
          </span>
          <button
            type="button"
            onClick={onOpenCheckinModule}
            className="whitespace-nowrap text-xs font-semibold text-accent hover:underline"
          >
            打卡详情
          </button>
        </div>
      </div>

      <div className="wb-scroller min-h-0 flex-1 overflow-y-auto pt-0.5">
        <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={28} showMonthLabels />
      </div>
    </section>
  );
}

export function DashboardTodosCard({
  doneTodayCount,
  todayTasksCount,
  onOpenTodosModule,
  children,
}: {
  doneTodayCount: number;
  todayTasksCount: number;
  onOpenTodosModule: () => void;
  children: ReactNode;
}) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="truncate text-sm font-bold text-txt">今日待办</h2>
          <span className="shrink-0 rounded-full bg-elevated px-2 py-0.5 text-[11px] font-semibold text-txt-secondary tabular-nums">
            {doneTodayCount} / {todayTasksCount}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenTodosModule}
          className="shrink-0 text-xs font-semibold text-accent hover:underline"
        >
          全部待办
        </button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

export function DashboardNotesCard({
  onOpenNotesModule,
  children,
}: {
  onOpenNotesModule: () => void;
  children: ReactNode;
}) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <h2 className="truncate text-sm font-bold text-txt">知识笔记</h2>
        <button
          type="button"
          onClick={onOpenNotesModule}
          className="shrink-0 text-xs font-semibold text-accent hover:underline"
        >
          打开笔记
        </button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}
