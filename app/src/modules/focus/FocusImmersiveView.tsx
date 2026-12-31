import { Clock, ExternalLink, Minimize2, Music2, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react';
import type { ActiveFocusState, AllowedAppItem, AppSettings, FocusMode } from '../../types/models';
import { formatTimerSeconds } from '../../utils/dateStats';
import { LiveNowClock } from './FocusTimerPanel';

interface FocusImmersiveViewProps {
  glassCardClass: string;
  focusScreen: AppSettings['focusScreen'];
  sceneName: string;
  soundLabel: string;
  active: ActiveFocusState | null;
  displaySec: number;
  progress: number;
  mode: FocusMode;
  durationMin: number;
  customTitle: string;
  lockMotto: string;
  allowedApps: AllowedAppItem[];
  onOpenSceneDrawer: () => void;
  onToggleMusic: () => void;
  isMusicPlaying: boolean;
  isMusicOpen: boolean;
  onOpenDeskClock: () => void;
  onExitImmersive: () => void;
  onStart: () => void;
  onPauseOrResume: () => void;
  onFinish: () => void;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

/** 专注工作室沉浸全屏视图 */
export function FocusImmersiveView({
  glassCardClass,
  focusScreen: fs,
  sceneName,
  soundLabel,
  active,
  displaySec,
  progress,
  mode,
  durationMin,
  customTitle,
  lockMotto,
  allowedApps,
  onOpenSceneDrawer,
  onToggleMusic,
  isMusicPlaying,
  isMusicOpen,
  onOpenDeskClock,
  onExitImmersive,
  onStart,
  onPauseOrResume,
  onFinish,
  onLaunchAllowedApp,
}: FocusImmersiveViewProps) {
  const hudAlignClass =
    fs.hudPosition === 'bottom-left'
      ? 'items-start justify-end p-6 md:p-10'
      : fs.hudPosition === 'top-left'
        ? 'items-start justify-start p-6 md:p-10'
        : 'items-center justify-center p-6';

  return (
    <div
      className={`relative flex h-full w-full flex-col ${hudAlignClass}`}
      style={{
        paddingTop: 'max(1.5rem, var(--safe-top))',
        paddingBottom: 'max(1.5rem, var(--safe-bottom))',
      }}
    >
      <div
        className="fixed inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-3 md:px-6"
        style={{ paddingTop: 'max(0.75rem, var(--safe-top))' }}
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/45 px-3 py-1.5 text-xs font-medium text-white backdrop-blur">
          {fs.showClock && <LiveNowClock />}
          {fs.showClock && <span className="opacity-45">·</span>}
          <span>{sceneName}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMusic}
            aria-label="开关音乐播放器"
            aria-pressed={isMusicOpen}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium text-white backdrop-blur transition ${
              isMusicOpen
                ? 'border-sky-400/55 bg-sky-500/35 hover:bg-sky-500/45'
                : 'border-white/20 bg-slate-950/45 hover:bg-slate-900/65'
            }`}
          >
            <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">音乐</span>
            {isMusicPlaying && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenSceneDrawer}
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
              onClick={onOpenDeskClock}
              aria-label="进入纯黑桌钟"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/45 px-3 text-xs font-medium text-white backdrop-blur hover:bg-slate-900/65"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">桌钟</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExitImmersive}
            aria-label="退出沉浸全屏"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 text-xs font-semibold text-white backdrop-blur hover:bg-white/25"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>退出沉浸</span>
          </button>
        </div>
      </div>

      <div className={`${glassCardClass} w-full max-w-md space-y-4 p-6 text-center md:p-8`}>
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
              onClick={onStart}
              className="wb-btn h-11 bg-sky-500 px-6 text-white hover:bg-sky-400"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>开始专注</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onPauseOrResume}
                className="wb-btn h-11 bg-sky-500 px-5 text-white hover:bg-sky-400"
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
                className="wb-btn h-11 border border-white/20 bg-white/10 px-4 text-white hover:bg-white/20"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>结束</span>
              </button>
            </>
          )}
        </div>

        {allowedApps.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 border-t border-white/10 pt-3">
            {allowedApps.slice(0, 5).map((app) => (
              <button
                key={app.packageName}
                type="button"
                onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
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
  );
}
