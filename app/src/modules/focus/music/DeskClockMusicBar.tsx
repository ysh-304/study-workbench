import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useMusicPlayer } from '../../../context/MusicPlayerContext';

/** OLED 纯黑桌钟底部极简控播条：仅播放中渲染，低亮度防刺眼并随容器 60 秒微移防烧屏 */
export function DeskClockMusicBar() {
  const {
    isAnyMusicPlaying,
    activeTitle,
    toggleActivePlayPause,
    skipActivePrev,
    skipActiveNext,
  } = useMusicPlayer();

  if (!isAnyMusicPlaying) return null;

  return (
    <div className="inline-flex max-w-[300px] items-center gap-2 rounded-full border border-slate-800/90 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-400">
      <Music2 className="h-3.5 w-3.5 shrink-0 text-sky-400/75" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{activeTitle || '正在播放'}</span>
      <button
        type="button"
        onClick={() => void skipActivePrev()}
        aria-label="上一首"
        className="p-1 text-slate-400 hover:text-slate-200"
      >
        <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => void toggleActivePlayPause()}
        aria-label={isAnyMusicPlaying ? '暂停音乐' : '播放音乐'}
        className="p-1 text-slate-200 hover:text-white"
      >
        {isAnyMusicPlaying ? (
          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        onClick={() => void skipActiveNext()}
        aria-label="下一首"
        className="p-1 text-slate-400 hover:text-slate-200"
      >
        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
