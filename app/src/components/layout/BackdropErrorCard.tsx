import { AlertTriangle } from 'lucide-react';
import type { TranscodeTargetFormat } from '../../types/models';
import type { VideoErrorState } from './useBackdropVideoGuard';

interface BackdropErrorCardProps {
  error: VideoErrorState;
  onRepair: (format: TranscodeTargetFormat) => void;
  onKeepWaiting: () => void;
  onRestoreSolid: () => void;
  onDismiss: () => void;
}

/** 背景视频前置快检/超时/解码错误非阻塞操作浮卡 */
export function BackdropErrorCard({
  error,
  onRepair,
  onKeepWaiting,
  onRestoreSolid,
  onDismiss,
}: BackdropErrorCardProps) {
  return (
    <div
      role="alert"
      className="pointer-events-auto fixed bottom-20 left-1/2 z-[78] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 space-y-2.5 rounded-2xl border border-amber-500/40 bg-card/95 p-3.5 text-xs text-txt shadow-2xl backdrop-blur-md md:bottom-6"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-bold text-txt">
            {error.kind === 'preprobe-incompatible'
              ? '前置快检：视频需转码优化'
              : error.kind === 'stall-timeout'
                ? '动态壁纸加载超时'
                : '动态壁纸无法播放'}
          </div>
          <div className="break-words text-[11px] leading-relaxed text-txt-secondary">
            「{error.title}」{error.detail}
            <span className="ml-1 inline-block rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-amber-600 dark:text-amber-400">
              {error.label}
            </span>
          </div>
          <div className="break-all rounded-lg bg-elevated/80 px-2 py-1.5 font-mono text-[10px] leading-snug text-txt-muted">
            {error.kind === 'preprobe-incompatible' && error.probeResult ? (
              <span>
                快检耗时 {error.probeResult.elapsedMs}ms
                {error.probeResult.width > 0
                  ? ` · ${error.probeResult.width}×${error.probeResult.height}`
                  : ''}
                {error.probeResult.frameRate > 0
                  ? ` @ ${Math.round(error.probeResult.frameRate)}fps`
                  : ''}
                {' · 已跳过播放器慢等待'}
              </span>
            ) : error.streamProbe ? (
              error.streamProbe.error ? (
                <span>流探测异常: {error.streamProbe.error}</span>
              ) : (
                <span>
                  HTTP {error.streamProbe.status} · {error.streamProbe.contentType || '-'} ·{' '}
                  {error.streamProbe.bytesReceived}B · {error.streamProbe.magicLabel}
                  {error.streamProbe.headHex
                    ? ` [${error.streamProbe.headHex.slice(0, 23)}]`
                    : ''}
                </span>
              )
            ) : (
              <span>正在探测视频流响应与魔数…</span>
            )}
            <div className="mt-0.5">
              解码能力: H.264={error.codecs.h264Main}/{error.codecs.h264Baseline} · VP8=
              {error.codecs.webmVp8}
            </div>
          </div>
          <div className="text-[11px] text-txt-muted">
            已停止自动转码以防止闪退。完整报告可在「设置 → 查看异常诊断」复制。
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {error.canRepair && (
          <>
            <button
              type="button"
              onClick={() => onRepair('mp4')}
              className={`wb-btn h-8 px-3 text-xs ${
                error.codecs.recommendedFormat === 'webm' ? 'wb-btn-outline' : 'wb-btn-primary'
              }`}
            >
              {error.optimized || error.origin === 'native' ? '强制 FFmpeg 重转' : '转码修复'}
            </button>
            <button
              type="button"
              onClick={() => onRepair('webm')}
              className={`wb-btn h-8 px-3 text-xs ${
                error.codecs.recommendedFormat === 'webm' ? 'wb-btn-primary' : 'wb-btn-outline'
              }`}
            >
              转为 WebM
            </button>
          </>
        )}
        {error.kind === 'stall-timeout' && (
          <button
            type="button"
            onClick={onKeepWaiting}
            className="wb-btn wb-btn-outline h-8 px-3 text-xs"
          >
            继续等待
          </button>
        )}
        <button
          type="button"
          onClick={onRestoreSolid}
          className="wb-btn wb-btn-outline h-8 px-3 text-xs"
        >
          恢复纯色壁纸
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
        >
          暂不处理
        </button>
      </div>
    </div>
  );
}
