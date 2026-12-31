import { AlertTriangle, Loader2 } from 'lucide-react';
import type { WallpaperCompatProbeResult } from '../../../native/wallpaperBridge';
import type { TranscodeProgressEvent, TranscodeTargetFormat } from '../../../types/models';

interface WallpaperStudioBannersProps {
  transcodeActive: boolean;
  transcodeProgress: TranscodeProgressEvent | null;
  modalProbeAlert: {
    id: string;
    title: string;
    result: WallpaperCompatProbeResult;
  } | null;
  onRepair: (format: TranscodeTargetFormat) => void;
  onCancelTranscode: () => void;
}

/** 壁纸库弹窗顶部 Top-Layer 内联提示条（前置快检告警 / 实时转码进度） */
export function WallpaperStudioBanners({
  transcodeActive,
  transcodeProgress,
  modalProbeAlert,
  onRepair,
  onCancelTranscode,
}: WallpaperStudioBannersProps) {
  return (
    <>
      {!transcodeActive && modalProbeAlert && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-bold text-txt">
                「{modalProbeAlert.title}」需转码优化（快检 {modalProbeAlert.result.elapsedMs}ms）
              </div>
              <div className="text-[11px] leading-relaxed text-txt-secondary">
                {modalProbeAlert.result.reason}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => onRepair('mp4')}
              className="wb-btn wb-btn-primary h-7 px-3 text-[11px]"
            >
              转码修复
            </button>
            <button
              type="button"
              onClick={() => onRepair('webm')}
              className="wb-btn wb-btn-outline h-7 px-3 text-[11px]"
            >
              转为 WebM
            </button>
          </div>
        </div>
      )}

      {transcodeActive && transcodeProgress && (
        <div className="flex items-center gap-3 rounded-2xl border border-accent/35 bg-accent-soft/60 px-3.5 py-2.5 text-xs">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-txt">{transcodeProgress.message}</span>
              <span className="shrink-0 font-bold text-accent tabular-nums">
                {transcodeProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-card/80">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200"
                style={{ width: `${Math.min(100, Math.max(4, transcodeProgress.percent))}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelTranscode}
            className="wb-btn wb-btn-outline h-7 shrink-0 px-2.5 text-[11px] text-rose-600 dark:text-rose-400"
          >
            取消
          </button>
        </div>
      )}
    </>
  );
}
