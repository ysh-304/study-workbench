import { useMemo, useState } from 'react';
import {
  filterVisibleCardsByModules,
  isCardModuleEnabled,
  normalizeDashboardCards,
} from '../../core/moduleRegistry';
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
import { DashboardBentoGrid } from './DashboardBentoGrid';
import { DashboardEditGrid } from './DashboardEditGrid';
import { DashboardNotesList, DashboardTodosList } from './DashboardQuickLists';

export function DashboardView() {
  const { settings, updateSettings } = useThemeSettings();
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
      dashboard: { ...settings.dashboard, cards },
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

  const todosNode = (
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
  );

  const notesNode = (
    <DashboardNotesList
      notes={notes}
      onOpenNotesModule={() => setActiveModule('notes')}
      onOpenNote={(noteId) => {
        setSelectedNoteId(noteId);
        setActiveModule('notes');
      }}
    />
  );

  if (dashboardEditMode) {
    return (
      <DashboardEditGrid
        normalizedCards={normalizedCards}
        editableCards={editableCards}
        showKpi={settings.dashboard.showKpi}
        streak={streak}
        todayEffectiveSec={focusStats.todayEffectiveSec}
        dailyGoalMin={settings.dailyGoalMin}
        sessions={sessions}
        checkins={checkins}
        todosNode={todosNode}
        notesNode={notesNode}
        onUpdateCards={updateCards}
        onToggleKpi={() =>
          void updateSettings({
            dashboard: { ...settings.dashboard, showKpi: !settings.dashboard.showKpi },
          })
        }
        onExitEdit={() => setDashboardEditMode(false)}
      />
    );
  }

  return (
    <DashboardBentoGrid
      visibleCardIds={visibleCardIds}
      showKpi={settings.dashboard.showKpi}
      todayKey={todayKey}
      checkedDateKeys={checkedDateKeys}
      streak={streak}
      todayCheckedIn={todayCheckedIn}
      dailyGoalMin={settings.dailyGoalMin}
      focusTodayMinutes={focusCompare.todayMinutes}
      focusDeltaPercent={focusCompare.deltaPercent}
      focusTotalYearHours={focusCompare.totalYearHours}
      focusTotalCount={focusStats.totalCount}
      focusCompletionRate={focusStats.completionRate}
      doneTodayCount={doneTodayCount}
      todayTasksCount={todayTasks.length}
      sessions={sessions}
      checkins={checkins}
      todosNode={todosNode}
      notesNode={notesNode}
      onQuickCheckin={() => void handleQuickCheckin()}
      onOpenCheckinModule={() => setActiveModule('checkin')}
      onOpenTodosModule={() => setActiveModule('todos')}
      onOpenNotesModule={() => setActiveModule('notes')}
    />
  );
}
