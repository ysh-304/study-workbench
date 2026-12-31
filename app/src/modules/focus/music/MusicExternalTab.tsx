import { useState, type CSSProperties } from 'react';
import {
  Disc3,
  ExternalLink,
  Music2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { canLaunchExternalMusicApp, formatMusicTime } from '../../../core/musicPlayer';
import { useMusicClock, useMusicPlayer } from '../../../context/MusicPlayerContext';
import type { AllowedAppItem } from '../../../types/models';

interface MusicExternalTabProps {
  isForceLockActive: boolean;
  allowedApps: AllowedAppItem[];
}

function sliderVars(value: number, max: number): CSSProperties {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));
  return {
    '--control-value': String(value),
    '--attr-min': '0',
    '--attr-max': String(safeMax),
    '--slider-progress': `${pct}%`,
  } as CSSProperties;
}

/** 外部第三方音乐 App 会话控制面板（含未授权免权限媒体键盲控降级与锁机白名单守卫） */
export function MusicExternalTab({ isForceLockActive, allowedApps }: MusicExternalTabProps) {
  const {
    nativeSupported,
    externalStatus,
    activeExternalSession,
    refreshExternalStatus,
    openExternalPermissionSettings,
    selectExternalSession,
    controlExternal,
    setSystemMusicVolume,
    openExternalAppGuarded,
  } = useMusicPlayer();
  const { positionMs, durationMs } = useMusicClock();

  const [draggingSeek, setDraggingSeek] = useState<number | null>(null);

  if (!nativeSupported) {
    return (
      <div className="rounded-xl border border-dashed border-white/20 px-4 py-6 text-center text-xs leading-relaxed text-white/65">
        外部音乐 App 联动仅在 Android 真机 APK 可用。
        <br />
        请切回「本机曲库」导入音频体验。
      </div>
    );
  }

  const volPct = Math.round(externalStatus.systemVolume * 100);
  const volumeControl = (
    <label className="flex items-center gap-2 text-[10px] text-white/65">
      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="shrink-0">媒体音量</span>
      <input
        type="range"
        min={0}
        max={100}
        step={2}
        value={volPct}
        aria-label="系统媒体音量"
        aria-valuetext={`${volPct}%`}
        style={sliderVars(volPct, 100)}
        onChange={(e) => void setSystemMusicVolume(Number(e.target.value) / 100)}
        className="wb-music-slider flex-1"
      />
      <span className="w-7 shrink-0 text-right tabular-nums">{volPct}%</span>
    </label>
  );

  if (!externalStatus.permissionGranted) {
    return (
      <div className="space-y-3">
        <div className="space-y-2 rounded-2xl border border-sky-400/30 bg-sky-500/12 p-3 text-[11px] leading-relaxed text-sky-100">
          <div className="flex items-center gap-1.5 font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-sky-300" aria-hidden="true" />
            <span>授予通知使用权以同步歌名与封面</span>
          </div>
          <p className="text-sky-100/80">
            仅读取系统媒体会话信息，零读取任何聊天消息或通知内容。未授权前仍可使用下方免权限媒体键盲控。
          </p>
          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void openExternalPermissionSettings()}
              className="wb-btn h-7 bg-sky-500 px-3 text-[11px] text-white hover:bg-sky-400"
            >
              前往授权
            </button>
            <button
              type="button"
              onClick={() => void refreshExternalStatus()}
              className="wb-btn h-7 border border-white/20 bg-white/10 px-2.5 text-[11px] text-white hover:bg-white/20"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>刷新状态</span>
            </button>
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-white/12 bg-white/6 p-3">
          <div className="text-center text-[11px] text-white/65">免权限媒体键盲控</div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void controlExternal('prev')}
              aria-label="上一首（系统媒体键）"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void controlExternal('toggle')}
              aria-label="播放或暂停（系统媒体键）"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-white hover:bg-sky-400"
            >
              <Play className="h-4.5 w-4.5 translate-x-0.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void controlExternal('next')}
              aria-label="下一首（系统媒体键）"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {volumeControl}
        </div>
      </div>
    );
  }

  if (!activeExternalSession) {
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-dashed border-white/20 px-4 py-5 text-center text-xs text-white/65">
          <Music2 className="mx-auto mb-2 h-6 w-6 text-white/40" aria-hidden="true" />
          <div>未检测到活跃的外部音乐会话</div>
          <div className="mt-1 text-[11px] text-white/50">
            先打开网易云 / QQ 音乐等播放一首歌曲后自动同步
          </div>
          <button
            type="button"
            onClick={() => void refreshExternalStatus()}
            className="wb-btn mx-auto mt-3 h-7 border border-white/20 bg-white/10 px-3 text-[11px] text-white hover:bg-white/20"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>重新检测</span>
          </button>
        </div>
        {volumeControl}
      </div>
    );
  }

  const canOpenApp = canLaunchExternalMusicApp(
    activeExternalSession.packageName,
    isForceLockActive,
    allowedApps,
  );
  const shownPos = draggingSeek !== null ? draggingSeek : Math.min(positionMs, durationMs || positionMs);

  return (
    <div className="space-y-3">
      {externalStatus.sessions.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {externalStatus.sessions.map((s) => (
            <button
              key={s.packageName}
              type="button"
              onClick={() => void selectExternalSession(s.packageName)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                s.packageName === activeExternalSession.packageName
                  ? 'bg-sky-500 text-white'
                  : 'bg-white/10 text-white/75 hover:bg-white/20'
              }`}
            >
              {s.appName}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-violet-500/35 to-sky-500/35 text-sky-200">
          {activeExternalSession.coverDataUrl ? (
            <img
              src={activeExternalSession.coverDataUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <Disc3
              className={`h-7 w-7 ${activeExternalSession.isPlaying ? 'animate-spin [animation-duration:10s]' : ''}`}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-white">
            {activeExternalSession.title || '未知曲目'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-white/65">
            {activeExternalSession.artist || activeExternalSession.appName}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] text-sky-200">
              {activeExternalSession.appName}
            </span>
            <button
              type="button"
              disabled={!canOpenApp}
              onClick={() =>
                void openExternalAppGuarded(
                  activeExternalSession.packageName,
                  activeExternalSession.appName,
                  isForceLockActive,
                  allowedApps,
                )
              }
              title={canOpenApp ? `打开 ${activeExternalSession.appName}` : '未在允许应用白名单内'}
              className="inline-flex items-center gap-0.5 rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-white/85 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>打开 App</span>
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {!canOpenApp && isForceLockActive && (
        <div className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-[10px] text-amber-200">
          强制锁机中：该音乐应用未在「允许应用」白名单内，仅支持窗内控播。
        </div>
      )}

      {durationMs > 0 && (
        <div className="space-y-1">
          <input
            type="range"
            min={0}
            max={Math.max(1000, durationMs)}
            step={500}
            value={shownPos}
            disabled={!activeExternalSession.canSeek}
            aria-label="外部音乐进度"
            aria-valuetext={`${formatMusicTime(shownPos)} / ${formatMusicTime(durationMs)}`}
            style={sliderVars(shownPos, Math.max(1000, durationMs))}
            onInput={(e) => setDraggingSeek(Number(e.currentTarget.value))}
            onChange={(e) => setDraggingSeek(Number(e.currentTarget.value))}
            onPointerUp={(e) => {
              const val = Number(e.currentTarget.value);
              setDraggingSeek(null);
              void controlExternal('seek', val);
            }}
            className="wb-music-slider w-full disabled:opacity-60"
          />
          <div className="flex justify-between text-[10px] text-white/60 tabular-nums">
            <span>{formatMusicTime(shownPos)}</span>
            <span>{formatMusicTime(durationMs)}</span>
          </div>
        </div>
      )}

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => void controlExternal('prev')}
          aria-label="上一首"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <SkipBack className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => void controlExternal('toggle')}
          aria-label={activeExternalSession.isPlaying ? '暂停' : '播放'}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-white shadow hover:bg-sky-400"
        >
          {activeExternalSession.isPlaying ? (
            <Pause className="h-4.5 w-4.5" aria-hidden="true" />
          ) : (
            <Play className="h-4.5 w-4.5 translate-x-0.5" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void controlExternal('next')}
          aria-label="下一首"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <SkipForward className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {volumeControl}
    </div>
  );
}
