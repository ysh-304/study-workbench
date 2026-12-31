import { useEffect, useState } from 'react';
import { ExternalLink, Minimize2, Pause, Play, Quote } from 'lucide-react';
import { setNativeKeepScreenOn } from '../../native/focusGuardBridge';
import type { ActiveFocusState } from '../../types/models';
import { formatTimerSeconds } from '../../utils/dateStats';
import { DeskClockMusicBar } from './music/DeskClockMusicBar';

interface ImmersiveDeskClockProps {
  open: boolean;
  active: ActiveFocusState | null;
  displaySec: number;
  progress: number;
  fallbackMotto: string;
  onClose: () => void;
  onTogglePause: () => void;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

/** OLED 纯黑极简常亮桌钟（60 秒像素微移防烧屏，退出自动恢复系统息屏） */
export function ImmersiveDeskClock({
  open,
  active,
  displaySec,
  progress,
  fallbackMotto,
  onClose,
  onTogglePause,
  onLaunchAllowedApp,
}: ImmersiveDeskClockProps) {
  const [shiftIdx, setShiftIdx] = useState(0);

  useEffect(() => {
    if (!open || !active) return;
    void setNativeKeepScreenOn(true);
    const id = window.setInterval(() => setShiftIdx((n) => (n + 1) % 4), 60_000);
    return () => {
      window.clearInterval(id);
      void setNativeKeepScreenOn(false);
    };
  }, [active?.sessionId, open]);

  if (!open || !active) return null;

  const offsets = [
    'translate(0px, 0px)',
    'translate(3px, -3px)',
    'translate(-3px, 2px)',
    'translate(2px, 3px)',
  ];
  const motto = active.lockMotto.trim() || fallbackMotto;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-between bg-black px-6 text-slate-100 select-none"
      style={{
        paddingTop: 'max(2rem, var(--safe-top))',
        paddingBottom: 'max(2rem, var(--safe-bottom))',
      }}
    >
      <div className="flex w-full max-w-2xl items-center justify-between gap-3">
        <span className="truncate text-xs font-medium text-slate-400">{active.taskTitle}</span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-3.5 text-xs font-medium text-slate-200 hover:border-slate-600"
        >
          <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          退出桌钟
        </button>
      </div>

      <div
        className="flex flex-col items-center text-center transition-transform duration-1000"
        style={{ transform: offsets[shiftIdx] }}
      >
        <div className="text-[76px] font-bold leading-none tracking-tight tabular-nums text-white sm:text-[116px]">
          {formatTimerSeconds(displaySec)}
        </div>

        <div className="mt-6 h-1 w-60 overflow-hidden rounded-full bg-slate-800 sm:w-80">
          <div
            className="h-full rounded-full bg-sky-500 transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
          />
        </div>

        <p className="mt-5 inline-flex max-w-md items-center gap-1.5 text-sm leading-relaxed text-slate-400">
          <Quote className="h-4 w-4 shrink-0 text-sky-400/80" aria-hidden="true" />
          <span>{motto}</span>
        </p>

        {active.forceLock && active.allowedApps.length > 0 && (
          <div className="mt-6 flex max-w-lg flex-wrap justify-center gap-2">
            {active.allowedApps.map((app) => (
              <button
                key={app.packageName}
                type="button"
                onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3.5 text-xs text-sky-200 hover:border-sky-500"
              >
                <span>{app.appName}</span>
                <ExternalLink className="h-3 w-3 opacity-75" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className="mt-6">
          <DeskClockMusicBar />
        </div>
      </div>

      <button
        type="button"
        onClick={onTogglePause}
        className="inline-flex h-11 items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-800"
      >
        {active.isRunning ? (
          <Pause className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
        )}
        <span>{active.isRunning ? (active.forceLock ? '密码暂停' : '暂停') : '继续'}</span>
      </button>
    </div>
  );
}
