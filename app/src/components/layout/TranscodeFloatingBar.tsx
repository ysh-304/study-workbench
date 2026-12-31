import { Loader2, X } from 'lucide-react';
import { useTranscodeProgress, useWallpaperLibrary } from '../../context/WorkbenchContext';

/** 独立订阅转码进度的轻量浮条，确保进度高频刷新不会触发 StudyBackdrop `<video>` 重渲染 */
export function TranscodeFloatingBar() {
  const progress = useTranscodeProgress();
  const { cancelTranscode } = useWallpaperLibrary();

  if (
    !progress ||
    progress.phase === 'done' ||
    progress.phase === 'cancelled' ||
    progress.phase === 'error'
  ) {
    return null;
  }

  return (
    <div
      className="fixed bottom-20 left-1/2 z-[80] flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 items-center gap-3 rounded-2xl border border-border-subtle bg-card/90 px-3.5 py-2.5 text-xs text-txt shadow-xl backdrop-blur-md md:bottom-6"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-semibold">{progress.message}</span>
          <span className="shrink-0 font-bold text-accent tabular-nums">{progress.percent}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={() => void cancelTranscode()}
        aria-label="取消视频转码"
        className="shrink-0 rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-rose-500"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
