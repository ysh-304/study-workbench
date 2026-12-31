import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { findActiveLyricIndex } from '../../../core/lyrics';
import { useMusicClock, useMusicPlayer } from '../../../context/MusicPlayerContext';

/** OLED 纯黑极简桌钟底部控播与单句歌词条：仅播放中渲染，低亮度防刺眼并随容器微移防烧屏 */
export function DeskClockMusicBar() {
  const {
    isAnyMusicPlaying,
    activeTitle,
    lyrics,
    toggleActivePlayPause,
    skipActivePrev,
    skipActiveNext,
  } = useMusicPlayer();
  const { positionMs } = useMusicClock();

  if (!isAnyMusicPlaying) return null;

  let currentLyric = '';
  if (lyrics.displayMode === 'status-bar' && lyrics.statusBarLine) {
    currentLyric = lyrics.statusBarLine;
  } else if (lyrics.displayMode === 'synced') {
    const idx = findActiveLyricIndex(lyrics.lines, positionMs, lyrics.offsetMs);
    if (idx >= 0) currentLyric = lyrics.lines[idx].text;
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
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
      {currentLyric && (
        <p className="max-w-sm truncate text-[11px] text-slate-500">{currentLyric}</p>
      )}
    </div>
  );
}
