import { Disc3, Maximize2, Pause, Play, SkipForward, X } from 'lucide-react';
import { useMusicPlayer } from '../../../context/MusicPlayerContext';
import type { AllowedAppItem } from '../../../types/models';

interface MusicMiniBarProps {
  isForceLockActive: boolean;
  allowedApps: AllowedAppItem[];
  onExpand: () => void;
  onHide: () => void;
}

/** 紧凑玻璃迷你控播条：折叠态展示封面/歌名/播放/下一首/展开/收起 */
export function MusicMiniBar({
  isForceLockActive,
  allowedApps,
  onExpand,
  onHide,
}: MusicMiniBarProps) {
  const {
    sourceMode,
    activeTitle,
    activeArtist,
    activeCoverUrl,
    isAnyMusicPlaying,
    activeExternalSession,
    preferredExternalAppName,
    toggleActivePlayPause,
    wakeAndPlayExternal,
    skipActiveNext,
  } = useMusicPlayer();

  const subtitle = activeExternalSession?.isPlaying
    ? activeExternalSession.appName
    : activeArtist ||
      (sourceMode === 'external' ? preferredExternalAppName || '外部音乐' : '本机曲库');

  const handleToggle = () => {
    if (sourceMode === 'external' && !isAnyMusicPlaying && !activeExternalSession?.isPlaying) {
      void wakeAndPlayExternal(isForceLockActive, allowedApps);
      return;
    }
    void toggleActivePlayPause();
  };

  return (
    <div
      className="flex w-full max-w-[300px] items-center gap-2 rounded-full border border-white/20 bg-slate-950/75 px-2.5 py-2 text-white shadow-2xl backdrop-blur-xl"
      role="region"
      aria-label="迷你音乐播放器"
    >
      <button
        type="button"
        onClick={onExpand}
        aria-label="展开音乐播放器"
        className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/12 text-sky-300 transition hover:scale-105"
      >
        {activeCoverUrl ? (
          <img
            src={activeCoverUrl}
            alt=""
            className={`h-full w-full object-cover ${isAnyMusicPlaying ? 'animate-spin [animation-duration:12s]' : ''}`}
          />
        ) : (
          <Disc3
            className={`h-5 w-5 ${isAnyMusicPlaying ? 'animate-spin [animation-duration:8s]' : ''}`}
            aria-hidden="true"
          />
        )}
      </button>

      <button
        type="button"
        onClick={onExpand}
        className="min-w-0 flex-1 text-left"
      >
        <div className="truncate text-xs font-semibold leading-tight text-white">
          {activeTitle || '未选择曲目'}
        </div>
        <div className="truncate text-[10px] leading-tight text-white/65">{subtitle}</div>
      </button>

      <button
        type="button"
        onClick={handleToggle}
        aria-label={isAnyMusicPlaying ? '暂停音乐' : '播放音乐'}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white hover:bg-sky-400"
      >
        {isAnyMusicPlaying ? (
          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Play className="h-3.5 w-3.5 translate-x-0.5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={() => void skipActiveNext()}
        aria-label="下一首"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
      >
        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onExpand}
        aria-label="展开音乐窗口"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
      >
        <Maximize2 className="h-3 w-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onHide}
        aria-label="收起音乐窗口"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
