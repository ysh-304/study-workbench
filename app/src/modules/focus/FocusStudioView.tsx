import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  BellRing,
  Clock,
  ExternalLink,
  Grid2x2Check,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Quote,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BUILTIN_AMBIENT_SOUNDS, getSceneById } from '../../core/scenes';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { useFocusClock, useFocusState } from '../../context/FocusContext';
import { useStudyData, useThemeWallpaper, useToastActions, useUiNav } from '../../context/WorkbenchContext';
import type { FocusMode } from '../../types/models';
import { formatTimerSeconds, getLocalDateKey } from '../../utils/dateStats';
import { launchNativeApp } from '../../utils/focusGuard';
import { PinLockModal } from '../../components/common/PinLockModal';
import { AllowedAppsModal } from './AllowedAppsModal';
import { ImmersiveDeskClock } from './ImmersiveDeskClock';
import { LockMottoModal } from './LockMottoModal';
import { WebLockOverlay } from './WebLockOverlay';

const SceneAudioDrawer = lazy(() =>
  import('./SceneAudioDrawer').then((m) => ({ default: m.SceneAudioDrawer })),
);

const MODE_OPTIONS: Array<{ id: FocusMode; label: string }> = [
  { id: 'pomodoro', label: '番茄钟' },
  { id: 'countdown', label: '倒计时' },
  { id: 'stopwatch', label: '正计时' },
  { id: 'micro5', label: '5分起步' },
];

const GRACE_PRESETS = [5, 10, 15, 30, 60];
const DURATION_PRESETS = [15, 25, 45, 60, 90];

function LiveNowClock() {
  const [text, setText] = useState(() =>
    new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      setText(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);
  return <span className="tabular-nums">{text}</span>;
}

export function FocusStudioView() {
  const { settings, updateSettings } = useThemeWallpaper();
  const { subjects, tasks } = useStudyData();
  const { isImmersive, setIsImmersive, pendingFocusTaskId, clearPendingFocusTask } = useUiNav();
  const { pushToast } = useToastActions();

  const {
    active,
    perms,
    webLockOverlayOpen,
    startFocus,
    pauseFocus,
    resumeFocus,
    finishFocus,
    simulateWebLockOverlay,
    dismissWebLockOverlay,
    requestNotification,
    requestOverlay,
    requestUsageAccess,
    requestBatteryUnrestricted,
    requestAccessibility,
  } = useFocusState();

  const { displaySec, progress } = useFocusClock();

  const [mode, setMode] = useState<FocusMode>(settings.defaultFocusMode);
  const [durationMin, setDurationMin] = useState<number>(settings.pomodoroFocusMin);
  const [taskId, setTaskId] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 'other');
  const [customTitle, setCustomTitle] = useState('');
  const [strictMode, setStrictMode] = useState(settings.strictModeDefault);
  const [forceLock, setForceLock] = useState(settings.forceLockDefault);

  const [sceneDrawerOpen, setSceneDrawerOpen] = useState(false);
  const [mottoModalOpen, setMottoModalOpen] = useState(false);
  const [appsModalOpen, setAppsModalOpen] = useState(false);
  const [deskClockOpen, setDeskClockOpen] = useState(false);
  const [pinModal, setPinModal] = useState<{
    open: boolean;
    mode: 'setup' | 'verify';
    actionLabel: string;
    pendingAction?: 'start' | 'pause' | 'finish' | 'abandon';
  }>({ open: false, mode: 'setup', actionLabel: '' });

  const todayKey = getLocalDateKey();
  const todayPendingTasks = useMemo(
    () => tasks.filter((t) => !t.completed && (t.dateKey === todayKey || t.repeatDaily)),
    [tasks, todayKey],
  );

  useEffect(() => {
    if (!pendingFocusTaskId) return;
    const found = tasks.find((t) => t.id === pendingFocusTaskId);
    if (found) {
      setTaskId(found.id);
      setSubjectId(found.subjectId);
      setDurationMin(found.estimatedMinutes || 25);
    }
    clearPendingFocusTask();
  }, [clearPendingFocusTask, pendingFocusTaskId, tasks]);

  useEffect(() => {
    if (!active) setDeskClockOpen(false);
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isImmersive && !sceneDrawerOpen && !mottoModalOpen && !appsModalOpen && !pinModal.open) {
        setIsImmersive(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [appsModalOpen, isImmersive, mottoModalOpen, pinModal.open, sceneDrawerOpen, setIsImmersive]);

  const fs = settings.focusScreen;
  const currentScene = getSceneById(fs.sceneId);
  const soundLabel =
    fs.ambientSound === 'none'
      ? '静音'
      : fs.ambientSound === 'auto'
        ? '场景默认'
        : BUILTIN_AMBIENT_SOUNDS.find((s) => s.id === fs.ambientSound)?.label ?? '自定义音频';

  const lockMotto = settings.focusLockMotto || DEFAULT_LOCK_MOTTO;

  const handleLaunchAllowedApp = async (packageName: string, appName: string) => {
    if (Capacitor.isNativePlatform()) {
      const ok = await launchNativeApp(packageName);
      if (!ok) pushToast(`未能打开「${appName}」`, 'error');
    } else {
      pushToast(`网页预览：已模拟放行并拉起「${appName}」`, 'info');
    }
  };

  const handleStart = async () => {
    const selectedTask = tasks.find((t) => t.id === taskId);
    const title = selectedTask?.title || customTitle.trim() || '自由专注';
    const res = await startFocus({
      mode,
      durationMinutes: mode === 'micro5' ? 5 : durationMin,
      taskId: selectedTask?.id,
      taskTitle: title,
      subjectId: selectedTask?.subjectId || subjectId,
      strictMode,
      forceLock: mode !== 'stopwatch' && forceLock,
    });
    if (!res.ok && res.needPinSetup) {
      setPinModal({
        open: true,
        mode: 'setup',
        actionLabel: '设置密码并启动',
        pendingAction: 'start',
      });
    }
  };

  const requestGuardedAction = (action: 'pause' | 'finish' | 'abandon', label: string) => {
    if (!active) return;
    if (active.forceLock && active.isRunning) {
      setPinModal({ open: true, mode: 'verify', actionLabel: label, pendingAction: action });
      return;
    }
    if (action === 'pause') void pauseFocus();
    if (action === 'finish') void finishFocus('completed');
    if (action === 'abandon') void finishFocus('abandoned', '主动结束');
  };

  const handlePinSuccess = async (pin: string) => {
    const action = pinModal.pendingAction;
    setPinModal((prev) => ({ ...prev, open: false }));
    if (pinModal.mode === 'setup') {
      await updateSettings({ focusLockPin: pin, focusLockPinMode: 'custom' });
      pushToast('锁屏密码已设置', 'success');
      if (action === 'start') {
        const selectedTask = tasks.find((t) => t.id === taskId);
        await startFocus({
          mode,
          durationMinutes: mode === 'micro5' ? 5 : durationMin,
          taskId: selectedTask?.id,
          taskTitle: selectedTask?.title || customTitle.trim() || '自由专注',
          subjectId: selectedTask?.subjectId || subjectId,
          strictMode,
          forceLock: mode !== 'stopwatch' && forceLock,
        });
      }
      return;
    }
    if (action === 'pause') await pauseFocus();
    if (action === 'finish') await finishFocus('completed');
    if (action === 'abandon') await finishFocus('abandoned', '密码提前结束');
  };

  const hudAlignClass =
    fs.hudPosition === 'bottom-left'
      ? 'items-start justify-end p-6 md:p-10'
      : fs.hudPosition === 'top-left'
        ? 'items-start justify-start p-6 md:p-10'
        : 'items-center justify-center p-6';

  const glassCard =
    'rounded-3xl border border-white/15 bg-slate-950/48 text-white shadow-xl backdrop-blur-xl';

  return (
    <>
      {isImmersive ? (
        <div
          className={`relative flex h-full w-full flex-col ${hudAlignClass}`}
          style={{
            paddingTop: 'max(1.5rem, var(--safe-top))',
            paddingBottom: 'max(1.5rem, var(--safe-bottom))',
          }}
        >
          {/* 沉浸顶部快捷栏 */}
          <div className="fixed inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-3 md:px-6"
            style={{ paddingTop: 'max(0.75rem, var(--safe-top))' }}>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/45 px-3 py-1.5 text-xs font-medium text-white backdrop-blur">
              {fs.showClock && <LiveNowClock />}
              {fs.showClock && <span className="opacity-45">·</span>}
              <span>{fs.sceneId.startsWith('custom:') ? '自定义场景' : currentScene.name}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSceneDrawerOpen(true)}
                aria-label="打开场景与白噪音"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/45 px-3 text-xs font-medium text-white backdrop-blur hover:bg-slate-900/65"
              >
                {fs.ambientSound === 'none' ? (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{soundLabel}</span>
              </button>
              {active && (
                <button
                  type="button"
                  onClick={() => setDeskClockOpen(true)}
                  aria-label="进入纯黑桌钟"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/45 px-3 text-xs font-medium text-white backdrop-blur hover:bg-slate-900/65"
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">桌钟</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsImmersive(false)}
                aria-label="退出沉浸全屏"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 text-xs font-semibold text-white backdrop-blur hover:bg-white/25"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>退出沉浸</span>
              </button>
            </div>
          </div>

          <div className={`${glassCard} w-full max-w-md space-y-4 p-6 text-center md:p-8`}>
            {fs.showTopic && (
              <div className="text-sm font-medium text-sky-200">
                {active ? active.taskTitle : customTitle.trim() || '自由专注'}
              </div>
            )}

            {fs.showCountdown && (
              <div className="text-6xl font-bold leading-none tracking-tight tabular-nums sm:text-7xl">
                {active ? formatTimerSeconds(displaySec) : `${mode === 'micro5' ? 5 : durationMin}:00`}
              </div>
            )}

            {active && active.targetDurationSec > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-sky-400 transition-[width] duration-500"
                  style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
                />
              </div>
            )}

            {fs.showMotto && (
              <p className="text-xs leading-relaxed text-slate-200/90">
                {active?.lockMotto || lockMotto}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {!active ? (
                <button
                  type="button"
                  onClick={() => void handleStart()}
                  className="wb-btn h-11 bg-sky-500 px-6 text-white hover:bg-sky-400"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>开始专注</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      active.isRunning
                        ? requestGuardedAction('pause', '暂停计时')
                        : void resumeFocus()
                    }
                    className="wb-btn h-11 bg-sky-500 px-5 text-white hover:bg-sky-400"
                  >
                    {active.isRunning ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => requestGuardedAction('finish', '提前结算')}
                    className="wb-btn h-11 border border-white/20 bg-white/10 px-4 text-white hover:bg-white/20"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>结束</span>
                  </button>
                </>
              )}
            </div>

            {(active?.allowedApps ?? settings.focusAllowedApps).length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 border-t border-white/10 pt-3">
                {(active?.allowedApps ?? settings.focusAllowedApps).slice(0, 5).map((app) => (
                  <button
                    key={app.packageName}
                    type="button"
                    onClick={() => void handleLaunchAllowedApp(app.packageName, app.appName)}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs text-sky-100 hover:bg-white/20"
                  >
                    <span>{app.appName}</span>
                    <ExternalLink className="h-3 w-3 opacity-75" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 左栏：计时核心 */}
          <section className={`${glassCard} space-y-5 p-5 md:p-6 lg:col-span-7`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-white/10 p-1">
                {MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(active)}
                    onClick={() => {
                      setMode(opt.id);
                      if (opt.id === 'pomodoro') setDurationMin(settings.pomodoroFocusMin);
                      if (opt.id === 'countdown') setDurationMin(settings.customCountdownMin);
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
                  onClick={() => setSceneDrawerOpen(true)}
                  className="wb-btn h-9 border border-white/20 bg-white/10 px-3 text-xs text-white hover:bg-white/20"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>场景与声音</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImmersive(true)}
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
                  分心 {active.distractionCount} 次 · 累计 {Math.round(active.distractionTotalMs / 1000)} 秒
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
                        onClick={() => setDurationMin(m)}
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
                          setDurationMin(Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 25))))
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
                      setTaskId(nextId);
                      const found = tasks.find((t) => t.id === nextId);
                      if (found) setSubjectId(found.subjectId);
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
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="输入本次学习主题…"
                      className="h-11 rounded-xl border border-white/20 bg-slate-900/70 px-3.5 text-sm text-white placeholder:text-white/45 outline-none"
                    />
                  ) : (
                    <select
                      aria-label="科目标签"
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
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
                  onClick={() => void handleStart()}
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
                    onClick={() =>
                      active.isRunning
                        ? requestGuardedAction('pause', '暂停计时')
                        : void resumeFocus()
                    }
                    className="wb-btn h-11 bg-sky-500 text-white hover:bg-sky-400"
                  >
                    {active.isRunning ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => requestGuardedAction('finish', '提前结算')}
                    className="wb-btn h-11 border border-white/20 bg-white/10 text-white hover:bg-white/20"
                  >
                    <Square className="h-4 w-4" aria-hidden="true" />
                    <span>结束结算</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeskClockOpen(true)}
                    className="wb-btn col-span-2 h-11 border border-white/20 bg-white/10 text-white hover:bg-white/20 sm:col-span-1"
                  >
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    <span>OLED 桌钟</span>
                  </button>
                </div>

                {active.forceLock && !Capacitor.isNativePlatform() && (
                  <button
                    type="button"
                    onClick={simulateWebLockOverlay}
                    className="wb-btn h-10 w-full border border-violet-400/50 bg-violet-500/25 text-xs text-violet-100 hover:bg-violet-500/35"
                  >
                    <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>模拟切屏触发锁屏遮罩</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 右栏：守护、锁机与自定义细节 */}
          <section className={`${glassCard} space-y-4 p-5 md:p-6 lg:col-span-5`}>
            <h2 className="text-sm font-bold text-white">守护与自定义细节</h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/8 px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <BellRing className="h-4.5 w-4.5 text-sky-300" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-bold">严格专注</div>
                    <div className="text-[11px] text-white/65 tabular-nums">
                      切屏宽限 {settings.leaveGraceSec} 秒
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label="开关严格专注"
                  checked={active ? active.strictMode : strictMode}
                  disabled={Boolean(active)}
                  onChange={(e) => {
                    setStrictMode(e.target.checked);
                    void updateSettings({ strictModeDefault: e.target.checked });
                  }}
                  className="h-5 w-5"
                />
              </div>

              {(active ? active.strictMode : strictMode) && !active && (
                <div className="flex flex-wrap items-center gap-1.5 px-1">
                  <span className="text-[11px] text-white/70">宽限秒数</span>
                  {GRACE_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => void updateSettings({ leaveGraceSec: sec })}
                      className={`rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${
                        settings.leaveGraceSec === sec
                          ? 'bg-sky-500 text-white'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {sec} 秒
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/8 px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <LockKeyhole className="h-4.5 w-4.5 text-violet-300" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-bold">强制锁机</div>
                    <div className="text-[11px] text-white/65">
                      {settings.focusLockPinMode === 'random'
                        ? '每次随机 6 位口令'
                        : settings.focusLockPin
                          ? '自定义数字密码'
                          : '尚未设置密码'}
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label="开关强制锁机"
                  checked={active ? active.forceLock : forceLock}
                  disabled={Boolean(active) || mode === 'stopwatch'}
                  onChange={(e) => {
                    setForceLock(e.target.checked);
                    void updateSettings({ forceLockDefault: e.target.checked });
                  }}
                  className="h-5 w-5"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      focusLockPinMode: settings.focusLockPinMode === 'random' ? 'custom' : 'random',
                    })
                  }
                  className="wb-btn h-9 border border-white/15 bg-white/10 px-2 text-xs text-white hover:bg-white/20"
                >
                  {settings.focusLockPinMode === 'random' ? '切回自定义密码' : '切换随机口令'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPinModal({ open: true, mode: 'setup', actionLabel: '设置密码' })
                  }
                  className="wb-btn h-9 border border-violet-300/40 bg-violet-500/30 px-2 text-xs text-white hover:bg-violet-500/45"
                >
                  {settings.focusLockPin ? '修改锁屏密码' : '设置锁屏密码'}
                </button>
              </div>
            </div>

            <div className="space-y-2 border-t border-white/12 pt-3">
              <button
                type="button"
                onClick={() => setMottoModalOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-2xl bg-white/10 px-3.5 py-2.5 text-left hover:bg-white/16"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-200">
                    <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>锁屏激励语</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-white/80">{lockMotto}</div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-sky-300">编辑</span>
              </button>

              <button
                type="button"
                onClick={() => setAppsModalOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-2xl bg-white/10 px-3.5 py-2.5 text-left hover:bg-white/16"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-violet-200">
                    <Grid2x2Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>允许应用 · {settings.focusAllowedApps.length} 个</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-white/75">
                    {settings.focusAllowedApps.length > 0
                      ? settings.focusAllowedApps.map((a) => a.appName).join('、')
                      : '未配置白名单'}
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-violet-300">管理</span>
              </button>
            </div>

            {Capacitor.isNativePlatform() && (
              <div className="space-y-2 border-t border-white/12 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>安卓守护权限</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {[
                    { label: '通知预警', ok: perms.notificationGranted, fn: requestNotification },
                    { label: '悬浮窗锁屏', ok: perms.overlayGranted, fn: requestOverlay },
                    { label: '应用识别', ok: perms.usageStatsGranted, fn: requestUsageAccess },
                    { label: '省电无限制', ok: perms.batteryUnrestricted, fn: requestBatteryUnrestricted },
                    { label: '无障碍极速守护', ok: perms.accessibilityGranted, fn: requestAccessibility },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void item.fn()}
                      className={`rounded-xl border px-2.5 py-2 text-left font-medium ${
                        item.ok
                          ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-100'
                          : 'border-amber-400/40 bg-amber-500/20 text-amber-100'
                      }`}
                    >
                      {item.ok ? `✓ ${item.label}` : item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {sceneDrawerOpen && (
        <Suspense fallback={null}>
          <SceneAudioDrawer open={sceneDrawerOpen} onClose={() => setSceneDrawerOpen(false)} />
        </Suspense>
      )}
      <LockMottoModal
        open={mottoModalOpen}
        value={lockMotto}
        onClose={() => setMottoModalOpen(false)}
        onSave={(motto) => updateSettings({ focusLockMotto: motto })}
      />
      <AllowedAppsModal
        open={appsModalOpen}
        selected={settings.focusAllowedApps}
        usageStatsGranted={perms.usageStatsGranted}
        accessibilityGranted={perms.accessibilityGranted}
        onRequestUsageAccess={requestUsageAccess}
        onClose={() => setAppsModalOpen(false)}
        onSave={(apps) => updateSettings({ focusAllowedApps: apps })}
      />
      <PinLockModal
        open={pinModal.open}
        mode={pinModal.mode}
        expectedPin={active?.activeLockPin}
        pinMode={active?.activeLockPinMode}
        lockMotto={active?.lockMotto}
        actionLabel={pinModal.actionLabel}
        cooldownKey={active?.sessionId ?? 'focus_pin'}
        onClose={() => setPinModal((prev) => ({ ...prev, open: false }))}
        onSuccess={(pin) => void handlePinSuccess(pin)}
      />
      <ImmersiveDeskClock
        open={deskClockOpen}
        active={active}
        displaySec={displaySec}
        progress={progress}
        fallbackMotto={lockMotto}
        onClose={() => setDeskClockOpen(false)}
        onTogglePause={() =>
          active?.isRunning ? requestGuardedAction('pause', '暂停计时') : void resumeFocus()
        }
        onLaunchAllowedApp={(pkg, name) => void handleLaunchAllowedApp(pkg, name)}
      />
      <WebLockOverlay
        open={webLockOverlayOpen}
        active={active}
        displaySec={displaySec}
        onReturn={dismissWebLockOverlay}
        onUnlocked={() => void finishFocus('abandoned', '锁屏密码提前解除')}
        onLaunchAllowedApp={(pkg, name) => void handleLaunchAllowedApp(pkg, name)}
      />
    </>
  );
}
