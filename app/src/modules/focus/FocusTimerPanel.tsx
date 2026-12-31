import { useEffect, useState } from 'react';
import {
  Clock,
  LockKeyhole,
  Maximize2,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { isNativePlatform } from '../../native/platform';
import type { ActiveFocusState, FocusMode, StudyTask, Subject } from '../../types/models';
import { formatTimerSeconds } from '../../utils/dateStats';

const MODE_OPTIONS: Array<{ id: FocusMode; label: string }> = [
  { id: 'pomodoro', label: '番茄钟' },
  { id: 'countdown', label: '倒计时' },
  { id: 'stopwatch', label: '正计时' },
  { id: 'micro5', label: '5分起步' },
];

const DURATION_PRESETS = [15, 25, 45, 60, 90];

export function LiveNowClock() {
  const [text, setText] = useState(() =>
    new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      setText(
        new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      );
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);
  return <span className="tabular-nums">{text}</span>;
}

interface FocusTimerPanelProps {
  glassCardClass: string;
  active: ActiveFocusState | null;
  displaySec: number;
  progress: number;
  mode: FocusMode;
  durationMin: number;
  taskId: string;
  subjectId: string;
  customTitle: string;
  soundLabel: string;
  tasks: StudyTask[];
  todayPendingTasks: StudyTask[];
  subjects: Subject[];
  pomodoroFocusMin: number;
  customCountdownMin: number;
  onSelectMode: (nextMode: FocusMode, suggestedMin?: number) => void;
  onDurationChange: (minutes: number) => void;
  onTaskChange: (nextTaskId: string, taskSubjectId?: string) => void;
  onSubjectChange: (nextSubjectId: string) => void;
  onCustomTitleChange: (title: string) => void;
  onOpenSceneDrawer: () => void;
  onEnterImmersive: () => void;
  onStart: () => void;
  onPauseOrResume: () => void;
  onFinish: () => void;
  onOpenDeskClock: () => void;
  onSimulateWebLock: () => void;
}

/** 专注工作室左栏：模式切换、大号计时核心与启停控制（自适应浅/深色与液态玻璃） */
export function FocusTimerPanel({
  glassCardClass,
  active,
  displaySec,
  progress,
  mode,
  durationMin,
  taskId,
  subjectId,
  customTitle,
  soundLabel,
  tasks,
  todayPendingTasks,
  subjects,
  pomodoroFocusMin,
  customCountdownMin,
  onSelectMode,
  onDurationChange,
  onTaskChange,
  onSubjectChange,
  onCustomTitleChange,
  onOpenSceneDrawer,
  onEnterImmersive,
  onStart,
  onPauseOrResume,
  onFinish,
  onOpenDeskClock,
  onSimulateWebLock,
}: FocusTimerPanelProps) {
  return (
    <section className={`${glassCardClass} flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5`}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-elevated p-1">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={Boolean(active)}
              onClick={() => {
                const suggested =
                  opt.id === 'pomodoro'
                    ? pomodoroFocusMin
                    : opt.id === 'countdown'
                      ? customCountdownMin
                      : undefined;
                onSelectMode(opt.id, suggested);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                (active?.mode ?? mode) === opt.id
                  ? 'bg-card text-txt shadow-sm'
                  : 'text-txt-secondary hover:text-txt'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenSceneDrawer}
            className="wb-btn wb-btn-outline h-9 px-3 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>氛围与壁纸</span>
          </button>
          <button
            type="button"
            onClick={onEnterImmersive}
            aria-label="进入沉浸全屏"
            className="wb-btn wb-btn-outline h-9 w-9 p-0"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-4 overflow-y-auto pt-3">
      <div className="py-2 text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-elevated px-3 py-1 text-xs font-medium text-accent">
          <LiveNowClock />
          <span className="opacity-50">·</span>
          <span>{soundLabel}</span>
          {active?.forceLock && (
            <>
              <span className="opacity-50">·</span>
              <span className="inline-flex items-center gap-1 font-semibold text-violet-700 dark:text-violet-300">
                <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                强制锁机
              </span>
            </>
          )}
        </div>

        <div className="mt-4 text-6xl font-bold leading-none tracking-tight text-txt tabular-nums sm:text-7xl">
          {active
            ? formatTimerSeconds(displaySec)
            : mode === 'stopwatch'
              ? '00:00'
              : `${String(mode === 'micro5' ? 5 : durationMin).padStart(2, '0')}:00`}
        </div>

        {active && active.targetDurationSec > 0 && (
          <div className="mx-auto mt-5 h-1.5 max-w-sm overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
            />
          </div>
        )}

        <div className="mt-3 text-sm font-medium text-txt-secondary">
          {active
            ? active.taskTitle
            : tasks.find((t) => t.id === taskId)?.title || customTitle.trim() || '自由专注'}
        </div>

        {active && (
          <div className="mt-2 text-xs text-txt-muted tabular-nums">
            分心 {active.distractionCount} 次 · 累计 {Math.round(active.distractionTotalMs / 1000)}{' '}
            秒
          </div>
        )}
      </div>

      {!active ? (
        <div className="space-y-4">
          {(mode === 'pomodoro' || mode === 'countdown') && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onDurationChange(m)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                    durationMin === m
                      ? 'bg-accent text-white shadow-xs'
                      : 'bg-elevated text-txt-secondary hover:bg-hover hover:text-txt'
                  }`}
                >
                  {m} 分钟
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded-xl border border-border-subtle bg-elevated px-2.5 py-1 text-xs">
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={durationMin}
                  onChange={(e) =>
                    onDurationChange(
                      Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 25))),
                    )
                  }
                  className="w-12 bg-transparent text-center font-semibold text-txt outline-none tabular-nums"
                />
                <span className="text-txt-muted">分钟</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <select
              aria-label="关联待办"
              value={taskId}
              onChange={(e) => {
                const nextId = e.target.value;
                const found = tasks.find((t) => t.id === nextId);
                onTaskChange(nextId, found?.subjectId);
              }}
              className="wb-input h-11"
            >
              <option value="">自由专注</option>
              {todayPendingTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>

            {!taskId ? (
              <input
                type="text"
                value={customTitle}
                onChange={(e) => onCustomTitleChange(e.target.value)}
                placeholder="输入本次学习主题…"
                className="wb-input h-11"
              />
            ) : (
              <select
                aria-label="科目标签"
                value={subjectId}
                onChange={(e) => onSubjectChange(e.target.value)}
                className="wb-input h-11"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={onStart}
            className="wb-btn wb-btn-primary h-12 w-full text-base shadow-md"
          >
            <Play className="h-5 w-5" aria-hidden="true" />
            <span>开始专注</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={onPauseOrResume}
              className="wb-btn wb-btn-primary h-11"
            >
              {active.isRunning ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续'}
              </span>
            </button>
            <button
              type="button"
              onClick={onFinish}
              className="wb-btn wb-btn-outline h-11"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
              <span>结束结算</span>
            </button>
            <button
              type="button"
              onClick={onOpenDeskClock}
              className="wb-btn wb-btn-outline col-span-2 h-11 sm:col-span-1"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>OLED 桌钟</span>
            </button>
          </div>

          {active.forceLock && !isNativePlatform() && (
            <button
              type="button"
              onClick={onSimulateWebLock}
              className="wb-btn h-10 w-full border border-violet-500/35 bg-violet-500/12 text-xs text-violet-700 hover:bg-violet-500/20 dark:border-violet-400/50 dark:bg-violet-500/25 dark:text-violet-100 dark:hover:bg-violet-500/35"
            >
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
              <span>模拟切屏触发锁屏遮罩</span>
            </button>
          )}
        </div>
      )}
      </div>
    </section>
  );
}
