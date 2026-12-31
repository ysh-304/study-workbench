import { useEffect, useState } from 'react';
import {
  Clock,
  LockKeyhole,
  Maximize2,
  Music2,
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
  onToggleMusic: () => void;
  isMusicPlaying: boolean;
  isMusicOpen: boolean;
  onEnterImmersive: () => void;
  onStart: () => void;
  onPauseOrResume: () => void;
  onFinish: () => void;
  onOpenDeskClock: () => void;
  onSimulateWebLock: () => void;
}

/** 专注工作室左栏：模式切换、大号计时核心与启停控制 */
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
  onToggleMusic,
  isMusicPlaying,
  isMusicOpen,
  onEnterImmersive,
  onStart,
  onPauseOrResume,
  onFinish,
  onOpenDeskClock,
  onSimulateWebLock,
}: FocusTimerPanelProps) {
  return (
    <section className={`${glassCardClass} space-y-5 p-5 md:p-6 lg:col-span-7`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-white/10 p-1">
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
                  ? 'bg-white text-slate-900 shadow'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMusic}
            aria-label="开关音乐播放器"
            aria-pressed={isMusicOpen}
            className={`wb-btn h-9 border px-3 text-xs text-white transition ${
              isMusicOpen
                ? 'border-sky-400/55 bg-sky-500/28 hover:bg-sky-500/38'
                : 'border-white/20 bg-white/10 hover:bg-white/20'
            }`}
          >
            <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>音乐</span>
            {isMusicPlaying && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenSceneDrawer}
            className="wb-btn h-9 border border-white/20 bg-white/10 px-3 text-xs text-white hover:bg-white/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>场景与声音</span>
          </button>
          <button
            type="button"
            onClick={onEnterImmersive}
            aria-label="进入沉浸全屏"
            className="wb-btn h-9 w-9 border border-white/20 bg-white/10 p-0 text-white hover:bg-white/20"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="py-4 text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-sky-200">
          <LiveNowClock />
          <span>·</span>
          <span>{soundLabel}</span>
          {active?.forceLock && (
            <>
              <span>·</span>
              <span className="inline-flex items-center gap-1 font-semibold text-violet-200">
                <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                强制锁机
              </span>
            </>
          )}
        </div>

        <div className="mt-4 text-6xl font-bold leading-none tracking-tight tabular-nums sm:text-7xl">
          {active
            ? formatTimerSeconds(displaySec)
            : mode === 'stopwatch'
              ? '00:00'
              : `${String(mode === 'micro5' ? 5 : durationMin).padStart(2, '0')}:00`}
        </div>

        {active && active.targetDurationSec > 0 && (
          <div className="mx-auto mt-5 h-1.5 max-w-sm overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-sky-400 transition-[width] duration-500"
              style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
            />
          </div>
        )}

        <div className="mt-3 text-sm text-white/80">
          {active
            ? active.taskTitle
            : tasks.find((t) => t.id === taskId)?.title || customTitle.trim() || '自由专注'}
        </div>

        {active && (
          <div className="mt-2 text-xs text-slate-300 tabular-nums">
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
                      ? 'bg-sky-500 text-white'
                      : 'bg-white/10 text-white/80 hover:bg-white/20'
                  }`}
                >
                  {m} 分钟
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 py-1 text-xs">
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
                  className="w-12 bg-transparent text-center font-semibold text-white outline-none tabular-nums"
                />
                <span className="text-white/75">分钟</span>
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
              className="h-11 rounded-xl border border-white/20 bg-slate-900/70 px-3 text-sm text-white outline-none"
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
                className="h-11 rounded-xl border border-white/20 bg-slate-900/70 px-3.5 text-sm text-white placeholder:text-white/45 outline-none"
              />
            ) : (
              <select
                aria-label="科目标签"
                value={subjectId}
                onChange={(e) => onSubjectChange(e.target.value)}
                className="h-11 rounded-xl border border-white/20 bg-slate-900/70 px-3 text-sm text-white outline-none"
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
            className="wb-btn h-12 w-full bg-sky-500 text-base text-white shadow-lg hover:bg-sky-400"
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
              className="wb-btn h-11 bg-sky-500 text-white hover:bg-sky-400"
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
              className="wb-btn h-11 border border-white/20 bg-white/10 text-white hover:bg-white/20"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
              <span>结束结算</span>
            </button>
            <button
              type="button"
              onClick={onOpenDeskClock}
              className="wb-btn col-span-2 h-11 border border-white/20 bg-white/10 text-white hover:bg-white/20 sm:col-span-1"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>OLED 桌钟</span>
            </button>
          </div>

          {active.forceLock && !isNativePlatform() && (
            <button
              type="button"
              onClick={onSimulateWebLock}
              className="wb-btn h-10 w-full border border-violet-400/50 bg-violet-500/25 text-xs text-violet-100 hover:bg-violet-500/35"
            >
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
              <span>模拟切屏触发锁屏遮罩</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
