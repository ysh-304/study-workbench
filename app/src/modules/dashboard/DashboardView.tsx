import { useMemo, useState } from 'react';
import {
  EditableCardGrid,
  type EditableCardItem,
} from '../../components/common/EditableCardGrid';
import { isPageCardEnabledByModules } from '../../core/pageLayouts';
import {
  useStudyData,
  useThemeSettings,
  useToastActions,
  useUiNav,
} from '../../context/WorkbenchContext';
import {
  computeCheckinStreak,
  computeFocusComparison,
  computeFocusStats,
  getLocalDateKey,
} from '../../utils/dateStats';
import {
  DashboardHeatmapCard,
  DashboardKpiFocusCard,
  DashboardKpiStreakCard,
  DashboardNotesCard,
  DashboardTodosCard,
} from './DashboardCards';
import { DashboardNotesList, DashboardTodosList } from './DashboardQuickLists';
import { FocusHeroCard } from './FocusHeroCard';
import { WeeklyCheckinCard } from './WeeklyCheckinCard';

export function DashboardView() {
  const { settings } = useThemeSettings();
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
  const { setActiveModule, setSelectedNoteId } = useUiNav();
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

  const focusDeltaText =
    focusCompare.deltaPercent !== null
      ? `${focusCompare.deltaPercent >= 0 ? '+' : ''}${focusCompare.deltaPercent}% 比昨日`
      : `目标 ${settings.dailyGoalMin} 分钟`;

  const streakSubText = todayCheckedIn ? '保持状态' : streak > 0 ? '今日待续签' : '今日开始打卡';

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

  const items = useMemo<EditableCardItem[]>(() => {
    const all: EditableCardItem[] = [
      {
        id: 'dashboard:focus',
        title: '专注与锁机速启',
        render: () => <FocusHeroCard />,
      },
      {
        id: 'dashboard:checkin',
        title: '今日打卡',
        render: () => (
          <WeeklyCheckinCard
            todayKey={todayKey}
            checkedDateKeys={checkedDateKeys}
            streak={streak}
            todayCheckedIn={todayCheckedIn}
            onCheckin={() => void handleQuickCheckin()}
          />
        ),
      },
      {
        id: 'dashboard:kpi-focus',
        title: '今日专注',
        render: () => (
          <DashboardKpiFocusCard
            focusTodayMinutes={focusCompare.todayMinutes}
            focusDeltaText={focusDeltaText}
          />
        ),
      },
      {
        id: 'dashboard:kpi-streak',
        title: '连续打卡',
        render: () => <DashboardKpiStreakCard streak={streak} streakSubText={streakSubText} />,
      },
      {
        id: 'dashboard:heatmap',
        title: '学习热力图',
        render: () => (
          <DashboardHeatmapCard
            focusTotalYearHours={focusCompare.totalYearHours}
            focusTotalCount={focusStats.totalCount}
            focusCompletionRate={focusStats.completionRate}
            sessions={sessions}
            checkins={checkins}
            onOpenCheckinModule={() => setActiveModule('checkin')}
          />
        ),
      },
      {
        id: 'dashboard:todos',
        title: '今日待办',
        render: () => (
          <DashboardTodosCard
            doneTodayCount={doneTodayCount}
            todayTasksCount={todayTasks.length}
            onOpenTodosModule={() => setActiveModule('todos')}
          >
            <DashboardTodosList
              todayTasks={todayTasks}
              subjectMap={subjectMap}
              quickTask={quickTask}
              onQuickTaskChange={setQuickTask}
              onQuickAdd={() => void handleQuickAddTask()}
              onToggleComplete={(task) =>
                void saveTask({
                  ...task,
                  completed: !task.completed,
                  completedAt: !task.completed ? Date.now() : undefined,
                  updatedAt: Date.now(),
                })
              }
              onStartFocus={startFocusForTask}
            />
          </DashboardTodosCard>
        ),
      },
      {
        id: 'dashboard:notes',
        title: '知识笔记',
        render: () => (
          <DashboardNotesCard onOpenNotesModule={() => setActiveModule('notes')}>
            <DashboardNotesList
              notes={notes}
              onOpenNotesModule={() => setActiveModule('notes')}
              onOpenNote={(noteId) => {
                setSelectedNoteId(noteId);
                setActiveModule('notes');
              }}
            />
          </DashboardNotesCard>
        ),
      },
    ];
    return all.filter((item) =>
      isPageCardEnabledByModules('dashboard', item.id, settings.enabledModules),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    checkedDateKeys,
    checkins,
    doneTodayCount,
    focusCompare.todayMinutes,
    focusCompare.totalYearHours,
    focusDeltaText,
    focusStats.completionRate,
    focusStats.totalCount,
    notes,
    quickTask,
    sessions,
    setActiveModule,
    setSelectedNoteId,
    settings.enabledModules,
    startFocusForTask,
    streak,
    streakSubText,
    subjectMap,
    todayCheckedIn,
    todayKey,
    todayTasks,
  ]);

  return (
    <EditableCardGrid
      pageId="dashboard"
      allowHide
      items={items}
      emptyState={
        <div className="wb-card py-14 text-center text-sm text-txt-muted">
          当前首页未显示卡片，点击右上角「自定义首页」或前往设置启用模块
        </div>
      }
    />
  );
}
