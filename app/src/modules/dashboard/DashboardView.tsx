import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Circle,
  FileText,
  Flame,
  LockKeyhole,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldCheck,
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
import { useFocusClock, useFocusState } from '../../context/FocusContext';
import { useWorkbench } from '../../context/WorkbenchContext';
import type { DashboardCardId } from '../../types/models';
import {
  computeCheckinStreak,
  computeFocusStats,
  formatDurationChinese,
  formatTimerSeconds,
  getLocalDateKey,
} from '../../utils/dateStats';
import { SubjectBadge } from '../../components/common/SubjectBadge';
import { YearlyHeatmap } from '../checkin/YearlyHeatmap';
import { BentoCardShell } from './BentoCardShell';

function FocusBentoContent() {
  const { active, isForceLockActive } = useFocusState();
  const { displaySec } = useFocusClock();
  const { setActiveModule, setIsImmersive, settings } = useWorkbench();

  return (
    <div className="bento-adaptive-row h-full">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs text-txt-muted">
          {active?.forceLock || settings.forceLockDefault ? (
            <span className="inline-flex items-center gap-1 font-semibold text-violet-600 dark:text-violet-400">
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
              {isForceLockActive ? '锁机中' : '已预设锁机'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-accent">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {settings.strictModeDefault ? '严格专注' : '常规模式'}
            </span>
          )}
          <span className="tabular-nums">宽限 {settings.leaveGraceSec} 秒</span>
        </div>

        <div className="mt-2 text-4xl font-bold tracking-tight text-txt tabular-nums">
          {active ? formatTimerSeconds(displaySec) : `${settings.pomodoroFocusMin}:00`}
        </div>
        <div className="mt-1 truncate text-xs text-txt-secondary">
          {active ? active.taskTitle : `已选允许应用 ${settings.focusAllowedApps.length} 个`}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveModule('focus')}
          className="wb-btn wb-btn-primary h-10 px-4"
        >
          {active?.isRunning ? (
            <>
              <Pause className="h-4 w-4" aria-hidden="true" />
              <span>查看计时</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>进入自习室</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveModule('focus');
            setIsImmersive(true);
          }}
          className="wb-btn wb-btn-outline h-10 px-3"
        >
          沉浸
        </button>
      </div>
    </div>
  );
}

export function DashboardView() {
  const {
    settings,
    subjects,
    subjectMap,
    tasks,
    sessions,
    checkins,
    notes,
    updateSettings,
    saveTask,
    saveCheckin,
    setActiveModule,
    setSelectedNoteId,
    startFocusForTask,
    pushToast,
  } = useWorkbench();

  const [editMode, setEditMode] = useState(false);
  const [quickTask, setQuickTask] = useState('');
  const todayKey = getLocalDateKey();

  const focusStats = useMemo(() => computeFocusStats(sessions, todayKey), [sessions, todayKey]);
  const streak = useMemo(() => computeCheckinStreak(checkins, todayKey), [checkins, todayKey]);
  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === todayKey || t.repeatDaily),
    [tasks, todayKey],
  );
  const doneTodayCount = todayTasks.filter((t) => t.completed).length;
  const todayCheckedIn = checkins.some((c) => c.dateKey === todayKey);

  const normalizedCards = useMemo(
    () => normalizeDashboardCards(settings.dashboard.cards),
    [settings.dashboard.cards],
  );
  const displayCards = useMemo(() => {
    if (editMode) {
      return normalizedCards.filter((card) =>
        isCardModuleEnabled(card.id, settings.enabledModules),
      );
    }
    return filterVisibleCardsByModules(normalizedCards, settings.enabledModules);
  }, [editMode, normalizedCards, settings.enabledModules]);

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
      reflection: todayCheckedIn ? '今日状态更新' : `已完成 ${Math.round(focusStats.todayEffectiveSec / 60)} 分钟专注`,
      createdAt: now,
      updatedAt: now,
    });
    pushToast('今日打卡完成', 'success');
  };

  const renderCardBody = (id: DashboardCardId) => {
    if (id === 'builtin:focus') {
      return <FocusBentoContent />;
    }
    if (id === 'builtin:checkin') {
      return (
        <div className="bento-adaptive-row h-full">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                连续 {streak} 天
              </span>
              {todayCheckedIn && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  今日已签
                </span>
              )}
            </div>
            <div className="mt-3 text-sm text-txt-secondary tabular-nums">
              今日已专注 <span className="whitespace-nowrap">{formatDurationChinese(focusStats.todayEffectiveSec)}</span> / 目标{' '}
              <span className="whitespace-nowrap">{settings.dailyGoalMin} 分钟</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((focusStats.todayEffectiveSec / 60 / Math.max(1, settings.dailyGoalMin)) * 100),
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickCheckin()}
              className="wb-btn wb-btn-primary h-10 px-4"
            >
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />
              <span>{todayCheckedIn ? '更新打卡' : '立即打卡'}</span>
            </button>
          </div>
        </div>
      );
    }

    if (id === 'builtin:todos') {
      return (
        <div className="flex h-full flex-col gap-3">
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
              className="wb-btn wb-btn-primary h-9 w-9 shrink-0 p-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="wb-scroller min-h-0 flex-1 space-y-1.5 overflow-y-auto">
            {todayTasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-txt-muted">暂无今日待办</div>
            ) : (
              todayTasks.slice(0, 6).map((task) => (
                <div
                  key={task.id}
                  className="flex items-center gap-2.5 rounded-xl border border-border-subtle bg-elevated/55 px-3 py-2"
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
                      <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4.5 w-4.5 text-txt-muted" aria-hidden="true" />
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
    }

    if (id === 'builtin:notes') {
      return (
        <div className="wb-scroller flex h-full flex-col gap-2 overflow-y-auto">
          {notes.length === 0 ? (
            <div className="py-8 text-center text-xs text-txt-muted">暂无笔记</div>
          ) : (
            notes.slice(0, 5).map((note) => (
              <button
                key={note.id}
                type="button"
                onClick={() => {
                  setSelectedNoteId(note.id);
                  setActiveModule('notes');
                }}
                className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-elevated/55 px-3 py-2.5 text-left transition hover:bg-hover"
              >
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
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
    }

    return <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={26} />;
  };

  return (
    <div className="space-y-4">
      {/* 顶栏操作条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-txt-muted tabular-nums">
          <span>{todayKey}</span>
          <span>·</span>
          <span>已启用 {settings.enabledModules.length} 个模块</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editMode && (
            <>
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
            </>
          )}
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={`wb-btn h-8 px-3 text-xs ${editMode ? 'wb-btn-primary' : 'wb-btn-outline'}`}
          >
            {editMode ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>完成布局</span>
              </>
            ) : (
              <>
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>自定义首页</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI 概览 */}
      {settings.dashboard.showKpi && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            {
              label: '今日专注',
              value: `${Math.round(focusStats.todayEffectiveSec / 60)} 分钟`,
              icon: Timer,
            },
            {
              label: '连续打卡',
              value: `${streak} 天`,
              icon: Flame,
            },
            {
              label: '今日待办',
              value: `${doneTodayCount} / ${todayTasks.length}`,
              icon: CheckCircle2,
            },
            {
              label: '专注守约率',
              value: focusStats.totalCount === 0 ? '—' : `${focusStats.completionRate}%`,
              icon: ShieldCheck,
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="wb-card flex items-center gap-3 p-3.5 md:p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-txt-muted">{kpi.label}</div>
                  <div className="truncate text-lg font-bold text-txt tabular-nums">
                    {kpi.value}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 12 列自定义 Bento 网格 */}
      {displayCards.length === 0 ? (
        <div className="wb-card py-14 text-center text-sm text-txt-muted">
          当前首页未显示卡片，点击右上角「自定义首页」或前往设置启用模块
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          {displayCards.map((card, idx) => (
            <BentoCardShell
              key={card.id}
              config={card}
              title={DASHBOARD_CARD_LABELS[card.id]}
              editMode={editMode}
              canMoveUp={idx > 0}
              canMoveDown={idx < displayCards.length - 1}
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
              headerExtra={
                card.id === 'builtin:todos' ? (
                  <button
                    type="button"
                    onClick={() => setActiveModule('todos')}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    全部待办
                  </button>
                ) : card.id === 'builtin:notes' ? (
                  <button
                    type="button"
                    onClick={() => setActiveModule('notes')}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    打开笔记
                  </button>
                ) : card.id === 'builtin:heatmap' ? (
                  <button
                    type="button"
                    onClick={() => setActiveModule('checkin')}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    打卡详情
                  </button>
                ) : null
              }
            >
              {renderCardBody(card.id)}
            </BentoCardShell>
          ))}
        </div>
      )}
    </div>
  );
}
