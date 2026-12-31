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
import { MusicLyricsPanel } from './MusicLyricsPanel';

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

/** 外部第三方音乐 App 控制面板：自适应浅/深色 + 左右分栏（控播 / 双通道实时歌词） */
export function MusicExternalTab({ isForceLockActive, allowedApps }: MusicExternalTabProps) {
  const {
    nativeSupported,
    externalStatus,
    activeExternalSession,
    installedMusicApps,
    preferredExternalPackage,
    preferredExternalAppName,
    wakeState,
    showLyrics,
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
      <div className="rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-xs leading-relaxed text-txt-muted">
        外部音乐 App 联动、自动唤醒与状态栏歌词仅在 Android 真机 APK 可用。
        <br />
        请切回「本机曲库」导入音频与 .lrc 歌词体验。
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
      {/* 通知使用权紧凑条（严格声明音乐白名单边界） */}
      {!externalStatus.permissionGranted && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent-soft/80 px-2.5 py-2 text-[10px] leading-snug text-txt-secondary">
          <div className="flex min-w-0 items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              授权通知使用权可同步歌名封面与音乐软件状态栏歌词（白名单仅限音乐 App，忽略一切其他通知）
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void openExternalPermissionSettings()}
              className="rounded-lg bg-accent px-2 py-1 font-semibold text-white hover:bg-accent-hover"
            >
              去授权
            </button>
            <button
              type="button"
              onClick={() => void refreshExternalStatus()}
              aria-label="刷新权限与会话状态"
              className="rounded-lg p-1 text-txt-secondary hover:bg-hover"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className={`grid grid-cols-1 gap-3 ${showLyrics ? 'sm:grid-cols-12' : ''}`}>
        <div className={`space-y-2.5 ${showLyrics ? 'sm:col-span-6' : ''}`}>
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
                      ? 'bg-accent text-white'
                      : 'bg-elevated text-txt-secondary hover:bg-hover hover:text-txt'
                  }`}
                >
                  {s.appName}
                </button>
              ))}
            </div>
          )}

          {/* 常驻唱片区 */}
          <div className="flex items-center gap-3">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border-subtle bg-accent-soft text-accent">
              {activeExternalSession?.coverDataUrl ? (
                <img
                  src={activeExternalSession.coverDataUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <Disc3
                  className={`h-6.5 w-6.5 ${isPlaying ? 'animate-spin [animation-duration:10s]' : ''}`}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-txt">
                {activeExternalSession?.title || '未在播放'}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-txt-muted">
                {activeExternalSession
                  ? activeExternalSession.artist || activeExternalSession.appName
                  : targetPkg
                    ? `点播放自动唤醒「${targetName}」`
                    : '请先选择默认音乐软件'}
              </div>
              {targetPkg && (
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="rounded-full bg-elevated px-2 py-0.5 text-[10px] text-txt-secondary">
                    {targetName}
                  </span>
                  <button
                    type="button"
                    disabled={!canOpenApp}
                    onClick={() =>
                      void openExternalAppGuarded(targetPkg, targetName, isForceLockActive, allowedApps)
                    }
                    title={canOpenApp ? `打开 ${targetName}` : '未在允许应用白名单内'}
                    className="inline-flex items-center gap-0.5 rounded-full border border-border-subtle bg-card px-2 py-0.5 text-[10px] text-txt-secondary hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40"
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
            <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-elevated px-2.5 py-1.5 text-[10px] leading-snug text-txt-secondary">
              {isWaking && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" aria-hidden="true" />}
              <span className="min-w-0 flex-1 break-words">{wakeState.message}</span>
            </div>
          )}

          {!canOpenApp && isForceLockActive && targetPkg && (
            <div className="rounded-lg bg-amber-500/12 px-2.5 py-1 text-[10px] text-amber-800 dark:text-amber-200">
              强制锁机中：该音乐应用未在允许应用白名单内，将仅尝试纯后台唤醒。
            </div>
          )}

          {/* 进度条 */}
          {activeExternalSession && durationMs > 0 && (
            <div className="space-y-0.5">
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
              <div className="flex justify-between text-[10px] text-txt-muted tabular-nums">
                <span>{formatMusicTime(shownPos)}</span>
                <span>{formatMusicTime(durationMs)}</span>
              </div>
            </div>
          )}

          {/* 常驻主控播键 */}
          <div className="flex items-center justify-center gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => void controlExternal('prev')}
              aria-label="上一首"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handlePrimaryPlay}
              aria-label={isPlaying ? '暂停' : `唤醒并播放${targetName}`}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-white shadow hover:bg-accent-hover"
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
              className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* 系统媒体音量 */}
          <label className="flex items-center gap-2 text-[10px] text-txt-muted">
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

        {showLyrics && (
          <div className="sm:col-span-6">
            <MusicLyricsPanel />
          </div>
        )}
      </div>
    </div>
  );
}
