import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  FileText,
  Flame,
  Play,
  Plus,
  RotateCcw,
  Star,
  Timer,
} from 'lucide-react';
import {
  DASHBOARD_CARD_LABELS,
  filterVisibleCardsByModules,
  isCardModuleEnabled,
  moveDashboardCard,
  normalizeDashboardCards,
  updateDashboardCard,
} from '../../core/moduleRegistry';
import { DEFAULT_DASHBOARD_CARDS } from '../../db/defaults';
import { useStudyData, useThemeWallpaper, useToastActions, useUiNav } from '../../context/WorkbenchContext';
import type { DashboardCardId } from '../../types/models';
import {
  computeCheckinStreak,
  computeFocusComparison,
  computeFocusStats,
  formatDurationChinese,
  getLocalDateKey,
} from '../../utils/dateStats';
import { SubjectBadge } from '../../components/common/SubjectBadge';
import { YearlyHeatmap } from '../checkin/YearlyHeatmap';
import { BentoCardShell } from './BentoCardShell';
import { FocusHeroCard } from './FocusHeroCard';
import { WeeklyCheckinCard } from './WeeklyCheckinCard';

export function DashboardView() {
  const { settings, updateSettings } = useThemeWallpaper();
  const {
    subjects,
    subjectMap,
    tasks,
    sessions,
    checkins,
    notes,
    saveTask,
    saveCheckin,
    startFocusForTask,
  } = useStudyData();
  const { dashboardEditMode, setDashboardEditMode, setActiveModule, setSelectedNoteId } = useUiNav();
  const { pushToast } = useToastActions();

  const [quickTask, setQuickTask] = useState('');
  const todayKey = getLocalDateKey();

  const focusStats = useMemo(() => computeFocusStats(sessions, todayKey), [sessions, todayKey]);
  const focusCompare = useMemo(
    () => computeFocusComparison(sessions, todayKey),
    [sessions, todayKey],
  );
  const streak = useMemo(() => computeCheckinStreak(checkins, todayKey), [checkins, todayKey]);
  const checkedDateKeys = useMemo(() => new Set(checkins.map((c) => c.dateKey)), [checkins]);
  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey || t.repeatDaily),
    [tasks, todayKey],
  );
  const doneTodayCount = todayTasks.filter((t) => t.completed).length;
  const todayCheckedIn = checkedDateKeys.has(todayKey);

  const normalizedCards = useMemo(
    () => normalizeDashboardCards(settings.dashboard.cards),
    [settings.dashboard.cards],
  );
  const visibleCardIds = useMemo(
    () =>
      new Set(
        filterVisibleCardsByModules(normalizedCards, settings.enabledModules).map((c) => c.id),
      ),
    [normalizedCards, settings.enabledModules],
  );
  const editableCards = useMemo(
    () => normalizedCards.filter((card) => isCardModuleEnabled(card.id, settings.enabledModules)),
    [normalizedCards, settings.enabledModules],
  );

  const updateCards = (cards: typeof normalizedCards) => {
    void updateSettings({
      dashboard: {
        ...settings.dashboard,
        cards,
      },
    });
  };

  const handleQuickAddTask = async () => {
    const title = quickTask.trim();
    if (!title) return;
    const now = Date.now();
    await saveTask({
      id: `task-${now.toString(36)}`,
      title,
      subjectId: subjects[0]?.id ?? 'other',
      dateKey: todayKey,
      estimatedMinutes: 25,
      priority: 'medium',
      completed: false,
      subtasks: [],
      sortOrder: tasks.length + 1,
      createdAt: now,
      updatedAt: now,
    });
    setQuickTask('');
    pushToast('已加入今日待办', 'success');
  };

  const handleQuickCheckin = async () => {
    const now = Date.now();
    await saveCheckin({
      dateKey: todayKey,
      mood: 'focused',
      reflection: todayCheckedIn
        ? '今日状态更新'
        : `已完成 ${focusCompare.todayMinutes} 分钟专注`,
      createdAt: now,
      updatedAt: now,
    });
    pushToast('今日打卡完成', 'success');
  };

  const renderTodosBody = () => (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex gap-2">
        <input
          type="text"
          value={quickTask}
          onChange={(e) => setQuickTask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleQuickAddTask();
          }}
          placeholder="新增一条今日待办…"
          className="wb-input h-9 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={() => void handleQuickAddTask()}
          aria-label="添加待办"
          className="wb-btn wb-btn-primary h-9 w-9 shrink-0 rounded-xl p-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {todayTasks.length === 0 ? (
          <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-subtle bg-elevated/35 text-center text-xs text-txt-muted">
            <span>暂无今日待办</span>
            <span className="text-[11px] opacity-80">在上方输入标题即可快速添加</span>
          </div>
        ) : (
          todayTasks.slice(0, 8).map((task) => (
            <div
              key={task.id}
              className="flex items-center gap-2.5 rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2 transition hover:bg-elevated/80"
            >
              <button
                type="button"
                onClick={() =>
                  void saveTask({
                    ...task,
                    completed: !task.completed,
                    completedAt: !task.completed ? Date.now() : undefined,
                    updatedAt: Date.now(),
                  })
                }
                aria-label={task.completed ? '设为未完成' : '设为已完成'}
                className="shrink-0 text-accent"
              >
                {task.completed ? (
                  <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Circle className="h-[18px] w-[18px] text-txt-muted" aria-hidden="true" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-sm font-medium ${
                    task.completed ? 'text-txt-muted line-through' : 'text-txt'
                  }`}
                >
                  {task.title}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <SubjectBadge subject={subjectMap.get(task.subjectId)} />
                  <span className="whitespace-nowrap text-[11px] text-txt-muted tabular-nums">
                    {task.estimatedMinutes} 分钟
                  </span>
                </div>
              </div>
              {!task.completed && (
                <button
                  type="button"
                  onClick={() => startFocusForTask(task.id)}
                  aria-label={`开始专注${task.title}`}
                  className="wb-btn wb-btn-ghost h-8 w-8 shrink-0 p-0 text-accent"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );

  const renderNotesBody = () => (
    <div className="wb-scroller flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-0.5">
      {notes.length === 0 ? (
        <div className="flex h-full min-h-[110px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-subtle bg-elevated/35 text-center text-xs text-txt-muted">
          <span>暂无笔记</span>
          <button
            type="button"
            onClick={() => setActiveModule('notes')}
            className="wb-btn wb-btn-outline h-7 px-3 text-xs"
          >
            去记录
          </button>
        </div>
      ) : (
        notes.slice(0, 6).map((note) => (
          <button
            key={note.id}
            type="button"
            onClick={() => {
              setSelectedNoteId(note.id);
              setActiveModule('notes');
            }}
            className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2.5 text-left transition hover:bg-hover"
          >
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-violet-500 dark:text-violet-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-txt">{note.title}</div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-txt-muted">
                <span>{note.folder}</span>
                {note.tags.length > 0 && <span>#{note.tags[0]}</span>}
              </div>
            </div>
            <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-txt-muted" aria-hidden="true" />
          </button>
        ))
      )}
    </div>
  );

  // 编辑态：沿用完整 Bento 卡片管理能力
  if (dashboardEditMode) {
    const renderEditCardBody = (id: DashboardCardId) => {
      if (id === 'builtin:focus') {
        return <FocusHeroCard />;
      }
      if (id === 'builtin:checkin') {
        return (
          <div className="text-xs text-txt-secondary tabular-nums">
            连续 {streak} 天 · 今日已专注 {formatDurationChinese(focusStats.todayEffectiveSec)} / 目标 {settings.dailyGoalMin} 分钟
          </div>
        );
      }
      if (id === 'builtin:todos') return renderTodosBody();
      if (id === 'builtin:notes') return renderNotesBody();
      return <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={26} compact />;
    };

    return (
      <div className="space-y-4">
        <div className="wb-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span className="text-xs font-medium text-txt-secondary">
            自定义模式：可调整卡片顺序、宽度、高度与显隐
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void updateSettings({
                  dashboard: {
                    ...settings.dashboard,
                    showKpi: !settings.dashboard.showKpi,
                  },
                })
              }
              className="wb-btn wb-btn-outline h-8 px-3 text-xs"
            >
              {settings.dashboard.showKpi ? '隐藏指标卡' : '显示指标卡'}
            </button>
            <button
              type="button"
              onClick={() =>
                updateCards(DEFAULT_DASHBOARD_CARDS.map((card) => ({ ...card })))
              }
              className="wb-btn wb-btn-outline h-8 px-3 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>恢复默认</span>
            </button>
            <button
              type="button"
              onClick={() => setDashboardEditMode(false)}
              className="wb-btn wb-btn-primary h-8 px-3 text-xs"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>完成布局</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          {editableCards.map((card, idx) => (
            <BentoCardShell
              key={card.id}
              config={card}
              title={DASHBOARD_CARD_LABELS[card.id]}
              editMode
              canMoveUp={idx > 0}
              canMoveDown={idx < editableCards.length - 1}
              onMove={(dir) => updateCards(moveDashboardCard(normalizedCards, card.id, dir))}
              onToggleSpan={() =>
                updateCards(
                  updateDashboardCard(normalizedCards, card.id, {
                    span: card.span === 12 ? 6 : 12,
                  }),
                )
              }
              onToggleRows={() =>
                updateCards(
                  updateDashboardCard(normalizedCards, card.id, {
                    rows: card.rows === 2 ? 1 : 2,
                  }),
                )
              }
              onToggleVisible={() =>
                updateCards(
                  updateDashboardCard(normalizedCards, card.id, {
                    visible: !card.visible,
                  }),
                )
              }
            >
              {renderEditCardBody(card.id)}
            </BentoCardShell>
          ))}
        </div>
      </div>
    );
  }

  // 正常态：Apple 风格非对称 Bento Grid
  const showFocus = visibleCardIds.has('builtin:focus');
  const showCheckin = visibleCardIds.has('builtin:checkin');
  const showKpi = settings.dashboard.showKpi;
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
    focusCompare.deltaPercent !== null
      ? `${focusCompare.deltaPercent >= 0 ? '+' : ''}${focusCompare.deltaPercent}% 比昨日`
      : `目标 ${settings.dailyGoalMin} 分钟`;

  const streakSubText = todayCheckedIn
    ? '保持状态'
    : streak > 0
      ? '今日待续签'
      : '今日开始打卡';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
      {/* 左/中主区（约 66%） */}
      {hasLeftArea && (
        <div className={`flex min-w-0 flex-col gap-4 ${hasRightArea ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          {(showFocus || showMiddleStack) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-stretch">
              {showFocus && (
                <div className={showMiddleStack ? 'md:col-span-7' : 'md:col-span-12'}>
                  <FocusHeroCard />
                </div>
              )}

              {showMiddleStack && (
                <div className={`flex flex-col gap-4 ${showFocus ? 'md:col-span-5' : 'md:col-span-12'}`}>
                  {showCheckin && (
                    <WeeklyCheckinCard
                      todayKey={todayKey}
                      checkedDateKeys={checkedDateKeys}
                      streak={streak}
                      todayCheckedIn={todayCheckedIn}
                      onCheckin={() => void handleQuickCheckin()}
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
                          {focusCompare.todayMinutes}{' '}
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

          {/* 底部跨宽学习热力图 */}
          {showHeatmap && (
            <section className="wb-card flex flex-1 flex-col justify-between gap-3 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-txt">学习热力图</h2>
                  <p className="mt-0.5 text-xs text-txt-muted tabular-nums">
                    过去 12 个月专注统计 · 累计 {focusCompare.totalYearHours} 小时
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                    <span>
                      专注守约率{' '}
                      {focusStats.totalCount === 0 ? '—' : `${focusStats.completionRate}%`}
                    </span>
                    {focusStats.totalCount > 0 && (
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveModule('checkin')}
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

      {/* 右侧纵向列（约 33%，铺满全高） */}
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
                    {doneTodayCount} / {todayTasks.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModule('todos')}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  全部待办
                </button>
              </div>
              <div className="min-h-0 flex-1">{renderTodosBody()}</div>
            </section>
          )}

          {showNotes && (
            <section className="wb-card flex min-h-[190px] flex-col p-4 md:p-5 lg:flex-[7]">
              <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-txt">知识笔记</h2>
                <button
                  type="button"
                  onClick={() => setActiveModule('notes')}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  打开笔记
                </button>
              </div>
              <div className="min-h-0 flex-1">{renderNotesBody()}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
