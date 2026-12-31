import type { ReactNode } from 'react';
import { Flame, Star, Timer } from 'lucide-react';
import type { CheckinRecord, DashboardCardId, FocusSession } from '../../types/models';
import { YearlyHeatmap } from '../checkin/YearlyHeatmap';
import { FocusHeroCard } from './FocusHeroCard';
import { WeeklyCheckinCard } from './WeeklyCheckinCard';

interface DashboardBentoGridProps {
  visibleCardIds: Set<DashboardCardId>;
  showKpi: boolean;
  todayKey: string;
  checkedDateKeys: Set<string>;
  streak: number;
  todayCheckedIn: boolean;
  dailyGoalMin: number;
  focusTodayMinutes: number;
  focusDeltaPercent: number | null;
  focusTotalYearHours: number;
  focusTotalCount: number;
  focusCompletionRate: number;
  doneTodayCount: number;
  todayTasksCount: number;
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  todosNode: ReactNode;
  notesNode: ReactNode;
  onQuickCheckin: () => void;
  onOpenCheckinModule: () => void;
  onOpenTodosModule: () => void;
  onOpenNotesModule: () => void;
}

/** 首页正常态：Apple 风格非对称 Bento 布局 */
export function DashboardBentoGrid({
  visibleCardIds,
  showKpi,
  todayKey,
  checkedDateKeys,
  streak,
  todayCheckedIn,
  dailyGoalMin,
  focusTodayMinutes,
  focusDeltaPercent,
  focusTotalYearHours,
  focusTotalCount,
  focusCompletionRate,
  doneTodayCount,
  todayTasksCount,
  sessions,
  checkins,
  todosNode,
  notesNode,
  onQuickCheckin,
  onOpenCheckinModule,
  onOpenTodosModule,
  onOpenNotesModule,
}: DashboardBentoGridProps) {
  const showFocus = visibleCardIds.has('builtin:focus');
  const showCheckin = visibleCardIds.has('builtin:checkin');
  const showMiddleStack = showCheckin || showKpi;
  const showHeatmap = visibleCardIds.has('builtin:heatmap');
  const showTodos = visibleCardIds.has('builtin:todos');
  const showNotes = visibleCardIds.has('builtin:notes');

  const hasLeftArea = showFocus || showMiddleStack || showHeatmap;
  const hasRightArea = showTodos || showNotes;

  if (!hasLeftArea && !hasRightArea) {
    return (
      <div className="wb-card py-14 text-center text-sm text-txt-muted">
        当前首页未显示卡片，点击右上角「自定义首页」或前往设置启用模块
      </div>
    );
  }

  const focusDeltaText =
    focusDeltaPercent !== null
      ? `${focusDeltaPercent >= 0 ? '+' : ''}${focusDeltaPercent}% 比昨日`
      : `目标 ${dailyGoalMin} 分钟`;

  const streakSubText = todayCheckedIn ? '保持状态' : streak > 0 ? '今日待续签' : '今日开始打卡';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
      {hasLeftArea && (
        <div
          className={`flex min-w-0 flex-col gap-4 ${hasRightArea ? 'lg:col-span-8' : 'lg:col-span-12'}`}
        >
          {(showFocus || showMiddleStack) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-stretch">
              {showFocus && (
                <div className={showMiddleStack ? 'md:col-span-7' : 'md:col-span-12'}>
                  <FocusHeroCard />
                </div>
              )}

              {showMiddleStack && (
                <div
                  className={`flex flex-col gap-4 ${showFocus ? 'md:col-span-5' : 'md:col-span-12'}`}
                >
                  {showCheckin && (
                    <WeeklyCheckinCard
                      todayKey={todayKey}
                      checkedDateKeys={checkedDateKeys}
                      streak={streak}
                      todayCheckedIn={todayCheckedIn}
                      onCheckin={onQuickCheckin}
                    />
                  )}

                  {showKpi && (
                    <div className="grid flex-1 grid-cols-2 gap-3 xl:gap-4">
                      <section className="wb-card flex flex-col justify-between p-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-txt-muted">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="truncate">今日专注</span>
                        </div>
                        <div className="mt-2 whitespace-nowrap text-xl font-bold tracking-tight text-txt tabular-nums">
                          {focusTodayMinutes}{' '}
                          <span className="text-xs font-semibold text-txt-secondary">分钟</span>
                        </div>
                        <div className="mt-1 truncate text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {focusDeltaText}
                        </div>
                      </section>

                      <section className="wb-card flex flex-col justify-between p-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-txt-muted">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500 dark:text-amber-400">
                            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="truncate">连续打卡</span>
                        </div>
                        <div className="mt-2 whitespace-nowrap text-xl font-bold tracking-tight text-txt tabular-nums">
                          {streak}{' '}
                          <span className="text-xs font-semibold text-txt-secondary">天</span>
                        </div>
                        <div className="mt-1 truncate text-[11px] font-medium text-txt-muted">
                          {streakSubText}
                        </div>
                      </section>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {showHeatmap && (
            <section className="wb-card flex flex-1 flex-col justify-between gap-3 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-txt">学习热力图</h2>
                  <p className="mt-0.5 text-xs text-txt-muted tabular-nums">
                    过去 12 个月专注统计 · 累计 {focusTotalYearHours} 小时
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                    <span>
                      专注守约率 {focusTotalCount === 0 ? '—' : `${focusCompletionRate}%`}
                    </span>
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

              <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={28} showMonthLabels />
            </section>
          )}
        </div>
      )}

      {hasRightArea && (
        <div
          className={`grid min-w-0 grid-cols-1 gap-4 ${
            hasLeftArea
              ? 'md:grid-cols-2 lg:col-span-4 lg:flex lg:flex-col'
              : 'md:grid-cols-2 lg:col-span-12'
          }`}
        >
          {showTodos && (
            <section className="wb-card flex min-h-[280px] flex-col p-4 md:p-5 lg:flex-[13]">
              <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-txt">今日待办</h2>
                  <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] font-semibold text-txt-secondary tabular-nums">
                    {doneTodayCount} / {todayTasksCount}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenTodosModule}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  全部待办
                </button>
              </div>
              <div className="min-h-0 flex-1">{todosNode}</div>
            </section>
          )}

          {showNotes && (
            <section className="wb-card flex min-h-[190px] flex-col p-4 md:p-5 lg:flex-[7]">
              <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-txt">知识笔记</h2>
                <button
                  type="button"
                  onClick={onOpenNotesModule}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  打开笔记
                </button>
              </div>
              <div className="min-h-0 flex-1">{notesNode}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
