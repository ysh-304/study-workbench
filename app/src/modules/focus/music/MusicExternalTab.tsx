import { useState, type CSSProperties } from 'react';
import {
  Disc3,
  ExternalLink,
  Loader2,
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
import { ExternalMusicAppPicker } from './ExternalMusicAppPicker';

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

/** 外部第三方音乐 App 控制面板：常驻 |< ▶ >| + 默认软件选择 + 三阶唤醒状态条 */
export function MusicExternalTab({ isForceLockActive, allowedApps }: MusicExternalTabProps) {
  const {
    nativeSupported,
    externalStatus,
    activeExternalSession,
    installedMusicApps,
    preferredExternalPackage,
    preferredExternalAppName,
    wakeState,
    refreshExternalStatus,
    refreshInstalledMusicApps,
    setPreferredExternalApp,
    openExternalPermissionSettings,
    selectExternalSession,
    controlExternal,
    wakeAndPlayExternal,
    setSystemMusicVolume,
    openExternalAppGuarded,
  } = useMusicPlayer();
  const { positionMs, durationMs } = useMusicClock();
  const [draggingSeek, setDraggingSeek] = useState<number | null>(null);

  if (!nativeSupported) {
    return (
      <div className="rounded-xl border border-dashed border-white/20 px-4 py-6 text-center text-xs leading-relaxed text-white/65">
        外部音乐 App 联动与自动唤醒仅在 Android 真机 APK 可用。
        <br />
        请切回「本机曲库」导入音频体验。
      </div>
    );
  }

  const targetPkg =
    activeExternalSession?.packageName ||
    preferredExternalPackage ||
    installedMusicApps[0]?.packageName ||
    '';
  const targetName =
    activeExternalSession?.appName ||
    preferredExternalAppName ||
    installedMusicApps[0]?.appName ||
    '外部音乐';
  const isPlaying = Boolean(activeExternalSession?.isPlaying);
  const isWaking =
    wakeState?.phase === 'background-trying' || wakeState?.phase === 'cold-launching';
  const canOpenApp = canLaunchExternalMusicApp(targetPkg, isForceLockActive, allowedApps);
  const volPct = Math.round(externalStatus.systemVolume * 100);
  const shownPos =
    draggingSeek !== null ? draggingSeek : Math.min(positionMs, durationMs || positionMs);

  const handlePrimaryPlay = () => {
    if (isPlaying) {
      void controlExternal('pause');
      return;
    }
    void wakeAndPlayExternal(isForceLockActive, allowedApps);
  };

  return (
    <div className="space-y-2.5">
      {/* 未授通知使用权时仅做紧凑提示，不遮挡常驻控播键 */}
      {!externalStatus.permissionGranted && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 py-2 text-[10px] leading-snug text-sky-100">
          <div className="flex min-w-0 items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
            <span className="truncate">授权通知使用权可同步歌名封面（零读通知内容）</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void openExternalPermissionSettings()}
              className="rounded-lg bg-sky-500 px-2 py-1 font-semibold text-white hover:bg-sky-400"
            >
              去授权
            </button>
            <button
              type="button"
              onClick={() => void refreshExternalStatus()}
              aria-label="刷新权限与会话状态"
              className="rounded-lg p-1 text-white/75 hover:bg-white/15"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* 默认外部音乐软件选择器 */}
      <ExternalMusicAppPicker
        apps={installedMusicApps}
        selectedPackage={preferredExternalPackage || targetPkg}
        selectedName={preferredExternalAppName || targetName}
        onSelect={(pkg, name) => setPreferredExternalApp(pkg, name)}
        onRefresh={() => void refreshInstalledMusicApps()}
      />

      {/* 多活跃会话切换胶囊 */}
      {externalStatus.sessions.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {externalStatus.sessions.map((s) => (
            <button
              key={s.packageName}
              type="button"
              onClick={() => void selectExternalSession(s.packageName)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                s.packageName === activeExternalSession?.packageName
                  ? 'bg-sky-500 text-white'
                  : 'bg-white/10 text-white/75 hover:bg-white/20'
              }`}
            >
              {s.appName}
            </button>
          ))}
        </div>
      )}

      {/* 常驻唱片区（活跃曲目或未播放待唤醒） */}
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-violet-500/35 to-sky-500/35 text-sky-200">
          {activeExternalSession?.coverDataUrl ? (
            <img
              src={activeExternalSession.coverDataUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <Disc3
              className={`h-7 w-7 ${isPlaying ? 'animate-spin [animation-duration:10s]' : ''}`}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-white">
            {activeExternalSession?.title || '未在播放'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-white/65">
            {activeExternalSession
              ? activeExternalSession.artist || activeExternalSession.appName
              : targetPkg
                ? `点播放自动唤醒「${targetName}」`
                : '请先选择默认音乐软件'}
          </div>
          {targetPkg && (
            <div className="mt-1 flex items-center gap-1.5">
              <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] text-sky-200">
                {targetName}
              </span>
              <button
                type="button"
                disabled={!canOpenApp}
                onClick={() =>
                  void openExternalAppGuarded(targetPkg, targetName, isForceLockActive, allowedApps)
                }
                title={canOpenApp ? `打开 ${targetName}` : '未在允许应用白名单内'}
                className="inline-flex items-center gap-0.5 rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-white/85 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>打开 App</span>
                <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 实时唤醒状态条 */}
      {wakeState && wakeState.message && (
        <div className="flex items-center gap-2 rounded-xl border border-white/12 bg-white/8 px-2.5 py-1.5 text-[10px] leading-snug text-sky-100">
          {isWaking && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-300" aria-hidden="true" />}
          <span className="min-w-0 flex-1 break-words">{wakeState.message}</span>
        </div>
      )}

      {!canOpenApp && isForceLockActive && targetPkg && (
        <div className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-[10px] text-amber-200">
          强制锁机中：该音乐应用未在允许应用白名单内，将仅尝试纯后台唤醒。
        </div>
      )}

      {/* 进度条（有活跃会话且含时长时展示） */}
      {activeExternalSession && durationMs > 0 && (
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

      {/* 常驻主控播键（任何状态均可直接点击起播唤醒） */}
      <div className="flex items-center justify-center gap-3 pt-0.5">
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
          onClick={handlePrimaryPlay}
          aria-label={isPlaying ? '暂停' : `唤醒并播放${targetName}`}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-white shadow hover:bg-sky-400"
        >
          {isWaking ? (
            <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
          ) : isPlaying ? (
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

      {/* 系统媒体音量 */}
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
    </div>
  );
}
