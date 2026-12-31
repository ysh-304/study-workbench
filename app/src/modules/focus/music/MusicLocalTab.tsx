import { useRef, useState, type CSSProperties } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatMusicTime, getPlayModeLabel, nextPlayMode } from '../../../core/musicPlayer';
import { useMusicClock, useMusicPlayer } from '../../../context/MusicPlayerContext';
import { MusicLyricsPanel } from './MusicLyricsPanel';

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

/** 本机离线曲库面板：自适应浅/深色 + 左右分栏（控播 / 实时歌词）+ 可折叠曲库列表 */
export function MusicLocalTab() {
  const {
    nativeSupported,
    localTracks,
    localFolders,
    localLoading,
    localState,
    currentLocalTrack,
    showLyrics,
    pickMusicFolder,
    refreshMusicFolders,
    removeMusicFolder,
    importLocalAudio,
    deleteLocalTrack,
    playLocalTrack,
    toggleLocalPlayPause,
    skipLocalNext,
    skipLocalPrev,
    seekLocal,
    setLocalPlayMode,
    setLocalVolume,
  } = useMusicPlayer();
  const { positionMs, durationMs } = useMusicClock();

  const [draggingSeek, setDraggingSeek] = useState<number | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveDuration = Math.max(durationMs, currentLocalTrack?.durationMs ?? 0);
  const shownPos =
    draggingSeek !== null ? draggingSeek : Math.min(positionMs, effectiveDuration || positionMs);

  const PlayModeIcon =
    localState.playMode === 'single'
      ? Repeat1
      : localState.playMode === 'shuffle'
        ? Shuffle
        : Repeat;

  const showLibrary = listOpen || localTracks.length === 0;

  return (
    <div className="space-y-3">
      <div className={`grid grid-cols-1 gap-3 ${showLyrics ? 'sm:grid-cols-12' : ''}`}>
        <div className={`space-y-2.5 ${showLyrics ? 'sm:col-span-6' : ''}`}>
          {/* 当前曲目封面与标题 */}
          <div className="flex items-center gap-3">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border-subtle bg-accent-soft text-accent">
              {currentLocalTrack?.coverDataUrl ? (
                <img src={currentLocalTrack.coverDataUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <Disc3
                  className={`h-6.5 w-6.5 ${localState.isPlaying ? 'animate-spin [animation-duration:10s]' : ''}`}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-txt">
                {currentLocalTrack?.title || '暂无本地曲目'}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-txt-muted">
                {currentLocalTrack
                  ? currentLocalTrack.artist || (currentLocalTrack.source === 'folder' ? '本地目录' : '已导入音频')
                  : nativeSupported
                    ? '扫描文件夹或导入音频后即可播放'
                    : '网页预览：导入音频后即可试听'}
              </div>
              {localState.error && (
                <div className="mt-0.5 truncate text-[10px] text-amber-600 dark:text-amber-300">
                  {localState.error}
                </div>
              )}
            </div>
          </div>

          {/* 进度条 */}
          <div className="space-y-0.5">
            <input
              type="range"
              min={0}
              max={Math.max(1000, effectiveDuration)}
              step={500}
              value={shownPos}
              disabled={!currentLocalTrack || effectiveDuration <= 0}
              aria-label="播放进度"
              aria-valuetext={`${formatMusicTime(shownPos)} / ${formatMusicTime(effectiveDuration)}`}
              style={sliderVars(shownPos, Math.max(1000, effectiveDuration))}
              onInput={(e) => setDraggingSeek(Number(e.currentTarget.value))}
              onChange={(e) => setDraggingSeek(Number(e.currentTarget.value))}
              onPointerUp={(e) => {
                const val = Number(e.currentTarget.value);
                setDraggingSeek(null);
                void seekLocal(val);
              }}
              onKeyUp={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  const val = Number(e.currentTarget.value);
                  setDraggingSeek(null);
                  void seekLocal(val);
                }
              }}
              className="wb-music-slider w-full disabled:opacity-40"
            />
            <div className="flex justify-between text-[10px] text-txt-muted tabular-nums">
              <span>{formatMusicTime(shownPos)}</span>
              <span>{effectiveDuration > 0 ? formatMusicTime(effectiveDuration) : '--:--'}</span>
            </div>
          </div>

          {/* 主控播栏 */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void setLocalPlayMode(nextPlayMode(localState.playMode))}
              title={`播放模式：${getPlayModeLabel(localState.playMode)}`}
              aria-label={`切换播放模式，当前${getPlayModeLabel(localState.playMode)}`}
              className="flex h-8 w-8 items-center justify-center rounded-full text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <PlayModeIcon className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={localTracks.length === 0}
                onClick={() => void skipLocalPrev()}
                aria-label="上一首"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt disabled:opacity-35"
              >
                <SkipBack className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={localTracks.length === 0}
                onClick={() => void toggleLocalPlayPause()}
                aria-label={localState.isPlaying ? '暂停' : '播放'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-white shadow hover:bg-accent-hover disabled:opacity-40"
              >
                {localState.isPlaying ? (
                  <Pause className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Play className="h-4.5 w-4.5 translate-x-0.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                disabled={localTracks.length === 0}
                onClick={() => void skipLocalNext()}
                aria-label="下一首"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt disabled:opacity-35"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void setLocalVolume(localState.volume > 0 ? 0 : 0.8)}
              aria-label={localState.volume > 0 ? '静音' : '恢复音量'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-txt-secondary hover:bg-hover hover:text-txt"
            >
              {localState.volume > 0 ? (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4 text-rose-500" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* 本地音量 */}
          <label className="flex items-center gap-2 text-[10px] text-txt-muted">
            <span className="w-7 shrink-0">音量</span>
            <input
              type="range"
              min={0}
              max={100}
              step={2}
              value={Math.round(localState.volume * 100)}
              aria-label="本机音乐音量"
              aria-valuetext={`${Math.round(localState.volume * 100)}%`}
              style={sliderVars(Math.round(localState.volume * 100), 100)}
              onChange={(e) => void setLocalVolume(Number(e.target.value) / 100)}
              className="wb-music-slider flex-1"
            />
            <span className="w-7 shrink-0 text-right tabular-nums">
              {Math.round(localState.volume * 100)}%
            </span>
          </label>
        </div>

        {showLyrics && (
          <div className="sm:col-span-6">
            <MusicLyricsPanel />
          </div>
        )}
      </div>

      {/* 曲库管理与折叠列表 */}
      <div className="space-y-2 border-t border-border-subtle pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {nativeSupported && (
              <button
                type="button"
                disabled={localLoading}
                onClick={() => void pickMusicFolder()}
                className="wb-btn wb-btn-outline h-7 px-2.5 text-[11px]"
              >
                <FolderOpen className="h-3 w-3" aria-hidden="true" />
                <span>{localLoading ? '扫描中…' : '扫描目录'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (nativeSupported) void importLocalAudio();
                else fileInputRef.current?.click();
              }}
              className="wb-btn wb-btn-outline h-7 px-2.5 text-[11px]"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>导入音频</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                void importLocalAudio(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {nativeSupported && localFolders.length > 0 && (
              <button
                type="button"
                disabled={localLoading}
                onClick={() => void refreshMusicFolders()}
                aria-label="刷新音乐目录"
                className="wb-btn wb-btn-outline h-7 px-2 text-[11px]"
              >
                <RefreshCw className={`h-3 w-3 ${localLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>

          {localTracks.length > 0 && (
            <button
              type="button"
              onClick={() => setListOpen((v) => !v)}
              aria-expanded={showLibrary}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border-subtle bg-elevated px-2.5 text-[11px] font-medium text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <span className="tabular-nums">曲库列表（{localTracks.length} 首）</span>
              {showLibrary ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {showLibrary && (
          <>
            {localFolders.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {localFolders.map((f) => (
                  <span
                    key={f.folderId}
                    className="inline-flex items-center gap-1 rounded-full bg-elevated px-2 py-0.5 text-[10px] text-txt-secondary"
                  >
                    <span className="max-w-[120px] truncate">{f.displayName}</span>
                    <span className="text-txt-muted tabular-nums">{f.itemCount}</span>
                    <button
                      type="button"
                      onClick={() => void removeMusicFolder(f.folderId)}
                      aria-label={`移除目录 ${f.displayName}`}
                      className="text-txt-muted hover:text-rose-500"
                    >
                      <X className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="wb-scroller max-h-40 space-y-1 overflow-y-auto pr-0.5">
              {localTracks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-strong px-3 py-4 text-center text-[11px] text-txt-muted">
                  曲库为空，支持 MP3 / FLAC / M4A / WAV / OGG 与同名 .lrc 歌词
                </div>
              ) : (
                localTracks.map((track) => {
                  const active = currentLocalTrack?.id === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition ${
                        active ? 'bg-accent-soft text-accent' : 'text-txt-secondary hover:bg-hover hover:text-txt'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void playLocalTrack(track.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">{track.title}</span>
                          {track.hasLrc && (
                            <span className="shrink-0 rounded bg-accent-soft px-1 text-[9px] font-semibold text-accent">
                              词
                            </span>
                          )}
                        </div>
                        {track.artist && (
                          <div className="truncate text-[10px] text-txt-muted">{track.artist}</div>
                        )}
                      </button>
                      {track.durationMs > 0 && (
                        <span className="shrink-0 text-[10px] text-txt-muted tabular-nums">
                          {formatMusicTime(track.durationMs)}
                        </span>
                      )}
                      {track.source === 'imported' && (
                        <button
                          type="button"
                          onClick={() => void deleteLocalTrack(track)}
                          aria-label={`删除 ${track.title}`}
                          className="shrink-0 p-1 text-txt-muted hover:text-rose-500"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
