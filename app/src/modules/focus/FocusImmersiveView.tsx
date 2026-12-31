import { Clock, ExternalLink, Minimize2, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react';
import type { ActiveFocusState, AllowedAppItem, AppSettings, FocusMode } from '../../types/models';
import { formatTimerSeconds } from '../../utils/dateStats';
import { LiveNowClock } from './FocusTimerPanel';
import { FocusMusicCard } from './music/FocusMusicCard';

interface FocusImmersiveViewProps {
  glassCardClass: string;
  focusScreen: AppSettings['focusScreen'];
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
  onOpenDeskClock: () => void;
  onExitImmersive: () => void;
  onStart: () => void;
  onPauseOrResume: () => void;
  onFinish: () => void;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

/** 专注工作室沉浸全屏视图（统一接入全局壁纸、自适应浅/深色液态玻璃与常驻紧凑音乐卡） */
export function FocusImmersiveView({
  glassCardClass,
  focusScreen: fs,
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
      className={`wb-scroller relative flex h-full w-full flex-col overflow-y-auto ${hudAlignClass}`}
      style={{
        paddingTop: 'max(4.5rem, calc(var(--safe-top) + 3.5rem))',
        paddingBottom: 'max(1.5rem, var(--safe-bottom))',
      }}
    >
      <div
        className="fixed inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-3 md:px-6"
        style={{ paddingTop: 'max(0.75rem, var(--safe-top))' }}
      >
        <div className="wb-card inline-flex items-center gap-2 rounded-full border-border-subtle px-3 py-1.5 text-xs font-medium text-txt">
          {fs.showClock && <LiveNowClock />}
          {fs.showClock && <span className="opacity-45">·</span>}
          <span>{fs.ambientSound === 'none' ? '沉浸自习' : soundLabel}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSceneDrawer}
            aria-label="打开氛围、声音与全局壁纸"
            className="wb-card inline-flex h-9 items-center gap-1.5 rounded-full border-border-subtle px-3 text-xs font-medium text-txt transition hover:bg-hover"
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
              className="wb-card inline-flex h-9 items-center gap-1.5 rounded-full border-border-subtle px-3 text-xs font-medium text-txt transition hover:bg-hover"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">桌钟</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExitImmersive}
            aria-label="退出沉浸全屏"
            className="wb-card inline-flex h-9 items-center gap-1.5 rounded-full border-border-subtle px-3 text-xs font-semibold text-txt transition hover:bg-hover"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>退出沉浸</span>
          </button>
        </div>
      </div>

      <div className={`${glassCardClass} w-full max-w-md space-y-4 p-6 text-center text-txt md:p-8`}>
        {fs.showTopic && (
          <div className="text-sm font-medium text-accent">
            {active ? active.taskTitle : customTitle.trim() || '自由专注'}
          </div>
        )}

        {fs.showCountdown && (
          <div className="text-6xl font-bold leading-none tracking-tight tabular-nums sm:text-7xl">
            {active ? formatTimerSeconds(displaySec) : `${mode === 'micro5' ? 5 : durationMin}:00`}
          </div>
        )}

        {active && active.targetDurationSec > 0 && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
            />
          </div>
        )}

        {fs.showMotto && (
          <p className="text-xs leading-relaxed text-txt-secondary">
            {active?.lockMotto || lockMotto}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {!active ? (
            <button
              type="button"
              onClick={onStart}
              className="wb-btn wb-btn-primary h-11 px-6"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>开始专注</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onPauseOrResume}
                className="wb-btn wb-btn-primary h-11 px-5"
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
                className="wb-btn wb-btn-outline h-11 px-4"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>结束</span>
              </button>
            </>
          )}
        </div>

        {allowedApps.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 border-t border-border-subtle pt-3">
            {allowedApps.slice(0, 5).map((app) => (
              <button
                key={app.packageName}
                type="button"
                onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-border-subtle bg-elevated px-2.5 text-xs text-txt-secondary hover:bg-hover hover:text-txt"
              >
                <span>{app.appName}</span>
                <ExternalLink className="h-3 w-3 opacity-75" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      <FocusMusicCard
        glassCardClass={glassCardClass}
        variant="immersive"
        isForceLockActive={Boolean(active?.forceLock)}
        allowedApps={allowedApps}
      />
    </div>
  );
}
