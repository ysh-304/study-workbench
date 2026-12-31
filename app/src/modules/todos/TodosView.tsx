import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Play,
  Plus,
  Repeat,
  Tag,
  Trash2,
} from 'lucide-react';
import { useStudyData, useToastActions } from '../../context/WorkbenchContext';
import type { StudyTask } from '../../types/models';
import { getLocalDateKey } from '../../utils/dateStats';
import { SubjectBadge } from '../../components/common/SubjectBadge';
import { EditableCardGrid } from '../../components/common/EditableCardGrid';
import { SubjectManagerModal } from './SubjectManagerModal';

const PRIORITY_LABELS: Record<StudyTask['priority'], { label: string; cls: string }> = {
  high: { label: '高优先', cls: 'bg-rose-500/12 text-rose-600 dark:text-rose-400' },
  medium: { label: '普通', cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  low: { label: '轻量', cls: 'bg-slate-500/12 text-slate-600 dark:text-slate-300' },
};

export function TodosView() {
  const { subjects, subjectMap, tasks, saveTask, deleteTask, startFocusForTask } = useStudyData();
  const { pushToast } = useToastActions();

  const todayKey = getLocalDateKey();
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 'other');
  const [estMin, setEstMin] = useState(25);
  const [priority, setPriority] = useState<StudyTask['priority']>('medium');
  const [repeatDaily, setRepeatDaily] = useState(false);
  const [subtaskDraftById, setSubtaskDraftById] = useState<Record<string, string>>({});

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (scope === 'today' && t.dateKey !== todayKey && !t.repeatDaily) return false;
      if (subjectFilter !== 'all' && t.subjectId !== subjectFilter) return false;
      return true;
    });
  }, [scope, subjectFilter, tasks, todayKey]);

  const handleAdd = async () => {
    const clean = title.trim();
    if (!clean) return;
    const now = Date.now();
    await saveTask({
      id: `task-${now.toString(36)}`,
      title: clean,
      subjectId: subjectMap.has(subjectId) ? subjectId : 'other',
      dateKey: todayKey,
      estimatedMinutes: Math.max(5, Math.min(240, Math.round(estMin || 25))),
      priority,
      completed: false,
      repeatDaily,
      subtasks: [],
      sortOrder: tasks.length + 1,
      createdAt: now,
      updatedAt: now,
    });
    setTitle('');
    pushToast('待办已添加', 'success');
  };

  const handleAddSubtask = async (task: StudyTask) => {
    const text = (subtaskDraftById[task.id] ?? '').trim();
    if (!text) return;
    await saveTask({
      ...task,
      subtasks: [...task.subtasks, { id: `st-${Date.now().toString(36)}`, title: text, done: false }],
      updatedAt: Date.now(),
    });
    setSubtaskDraftById((prev) => ({ ...prev, [task.id]: '' }));
  };

  return (
    <>
      <EditableCardGrid
        pageId="todos"
        items={[
          {
            id: 'todos:composer',
            title: '新增待办',
            render: () => (
              <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
                <div className="wb-scroller min-h-0 flex-1 space-y-3 overflow-y-auto">
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleAdd();
                      }}
                      placeholder="输入学习任务标题…"
                      className="wb-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAdd()}
                      className="wb-btn wb-btn-primary h-11 shrink-0 px-5"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>新增待办</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="选择科目"
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="h-9 rounded-xl border border-border-subtle bg-elevated px-2.5 text-xs text-txt outline-none"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="优先级"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as StudyTask['priority'])}
                      className="h-9 rounded-xl border border-border-subtle bg-elevated px-2.5 text-xs text-txt outline-none"
                    >
                      <option value="high">高优先</option>
                      <option value="medium">普通</option>
                      <option value="low">轻量</option>
                    </select>

                    <label className="inline-flex h-9 items-center gap-1 rounded-xl border border-border-subtle bg-elevated px-2.5">
                      <input
                        type="number"
                        min={5}
                        max={240}
                        value={estMin}
                        onChange={(e) => setEstMin(Number(e.target.value) || 25)}
                        className="w-12 bg-transparent text-center font-semibold text-txt outline-none tabular-nums"
                      />
                      <span className="text-txt-muted">分钟</span>
                    </label>

                    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-elevated px-2.5 text-txt-secondary">
                      <input
                        type="checkbox"
                        checked={repeatDaily}
                        onChange={(e) => setRepeatDaily(e.target.checked)}
                        className="h-3.5 w-3.5"
                      />
                      <span>每日重复</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => setSubjectModalOpen(true)}
                      className="wb-btn wb-btn-outline ml-auto h-9 px-3 text-xs"
                    >
                      <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>管理科目</span>
                    </button>
                  </div>
                </div>
              </section>
            ),
          },
          {
            id: 'todos:list',
            title: '筛选与待办列表',
            render: () => (
              <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                  <div className="inline-flex rounded-xl border border-border-subtle bg-elevated/70 p-1">
                    {(
                      [
                        ['today', '今日待办'],
                        ['all', '全部计划'],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setScope(k)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          scope === k ? 'bg-accent text-white' : 'text-txt-secondary hover:text-txt'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSubjectFilter('all')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        subjectFilter === 'all'
                          ? 'bg-accent-soft text-accent'
                          : 'border border-border-subtle bg-elevated/60 text-txt-secondary'
                      }`}
                    >
                      全部科目
                    </button>
                    {subjects.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSubjectFilter(s.id)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                          subjectFilter === s.id
                            ? 'bg-accent-soft text-accent'
                            : 'border border-border-subtle bg-elevated/60 text-txt-secondary'
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wb-scroller min-h-0 flex-1 space-y-2.5 overflow-y-auto pt-3">
                  {filteredTasks.length === 0 ? (
                    <div className="flex h-full min-h-[120px] items-center justify-center rounded-xl border border-dashed border-border-subtle bg-elevated/35 text-sm text-txt-muted">
                      暂无待办任务
                    </div>
                  ) : (
                    filteredTasks.map((task) => {
                      const p = PRIORITY_LABELS[task.priority];
                      const doneSubs = task.subtasks.filter((x) => x.done).length;
                      return (
                        <article
                          key={task.id}
                          className="space-y-2.5 rounded-2xl border border-border-subtle bg-elevated/55 p-3.5"
                        >
                          <div className="flex items-start gap-3">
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
                              aria-label={task.completed ? '设为未完成' : '标记完成'}
                              className="mt-0.5 shrink-0 text-accent"
                            >
                              {task.completed ? (
                                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                              ) : (
                                <Circle className="h-5 w-5 text-txt-muted" aria-hidden="true" />
                              )}
                            </button>

                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-sm font-semibold ${
                                  task.completed ? 'text-txt-muted line-through' : 'text-txt'
                                }`}
                              >
                                {task.title}
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                                <SubjectBadge subject={subjectMap.get(task.subjectId)} />
                                <span className={`rounded-full px-2 py-0.5 font-medium ${p.cls}`}>
                                  {p.label}
                                </span>
                                <span className="text-txt-muted tabular-nums">
                                  {task.estimatedMinutes} 分钟
                                </span>
                                {task.repeatDaily && (
                                  <span className="inline-flex items-center gap-1 text-txt-muted">
                                    <Repeat className="h-3 w-3" aria-hidden="true" />
                                    每日
                                  </span>
                                )}
                                {task.subtasks.length > 0 && (
                                  <span className="text-txt-muted tabular-nums">
                                    子任务 {doneSubs}/{task.subtasks.length}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {!task.completed && (
                                <button
                                  type="button"
                                  onClick={() => startFocusForTask(task.id)}
                                  className="wb-btn wb-btn-outline h-8 px-2.5 text-xs text-accent"
                                >
                                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>去专注</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void deleteTask(task.id)}
                                aria-label={`删除${task.title}`}
                                className="wb-btn wb-btn-ghost h-8 w-8 p-0 text-rose-500"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 border-t border-border-subtle pt-2.5 pl-8">
                            {task.subtasks.map((st) => (
                              <label
                                key={st.id}
                                className="flex cursor-pointer items-center gap-2 text-xs text-txt-secondary"
                              >
                                <input
                                  type="checkbox"
                                  checked={st.done}
                                  onChange={() =>
                                    void saveTask({
                                      ...task,
                                      subtasks: task.subtasks.map((x) =>
                                        x.id === st.id ? { ...x, done: !x.done } : x,
                                      ),
                                      updatedAt: Date.now(),
                                    })
                                  }
                                  className="h-3.5 w-3.5"
                                />
                                <span className={st.done ? 'text-txt-muted line-through' : ''}>
                                  {st.title}
                                </span>
                              </label>
                            ))}
                            <div className="flex gap-1.5 pt-1">
                              <input
                                type="text"
                                value={subtaskDraftById[task.id] ?? ''}
                                onChange={(e) =>
                                  setSubtaskDraftById((prev) => ({
                                    ...prev,
                                    [task.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleAddSubtask(task);
                                }}
                                placeholder="添加子步骤…"
                                className="wb-input h-8 max-w-xs py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleAddSubtask(task)}
                                aria-label="添加子步骤"
                                className="wb-btn wb-btn-outline h-8 px-2.5 text-xs"
                              >
                                添加
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            ),
          },
        ]}
      />

      <SubjectManagerModal open={subjectModalOpen} onClose={() => setSubjectModalOpen(false)} />
    </>
  );
}
