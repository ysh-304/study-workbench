import { useRef, useState, type CSSProperties } from 'react';
import {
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

/** 本机离线曲库面板：封面、进度拖拽、模式/音量控制、SAF 目录与单曲导入列表 */
export function MusicLocalTab() {
  const {
    nativeSupported,
    localTracks,
    localFolders,
    localLoading,
    localState,
    currentLocalTrack,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveDuration = Math.max(durationMs, currentLocalTrack?.durationMs ?? 0);
  const shownPos = draggingSeek !== null ? draggingSeek : Math.min(positionMs, effectiveDuration || positionMs);

  const PlayModeIcon =
    localState.playMode === 'single'
      ? Repeat1
      : localState.playMode === 'shuffle'
        ? Shuffle
        : Repeat;

  return (
    <div className="space-y-3">
      {/* 当前曲目封面与标题 */}
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-sky-500/35 to-indigo-500/35 text-sky-200">
          {currentLocalTrack?.coverDataUrl ? (
            <img src={currentLocalTrack.coverDataUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <Disc3
              className={`h-7 w-7 ${localState.isPlaying ? 'animate-spin [animation-duration:10s]' : ''}`}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-white">
            {currentLocalTrack?.title || '暂无本地曲目'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-white/65">
            {currentLocalTrack
              ? currentLocalTrack.artist || (currentLocalTrack.source === 'folder' ? '本地目录' : '已导入音频')
              : nativeSupported
                ? '点击下方扫描文件夹或导入音频'
                : '网页预览：导入音频后即可试听'}
          </div>
          {localState.error && (
            <div className="mt-0.5 truncate text-[10px] text-amber-300">{localState.error}</div>
          )}
        </div>
      </div>

      {/* 进度条 */}
      <div className="space-y-1">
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
        <div className="flex justify-between text-[10px] text-white/60 tabular-nums">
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
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 hover:bg-white/15 hover:text-white"
        >
          <PlayModeIcon className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={localTracks.length === 0}
            onClick={() => void skipLocalPrev()}
            aria-label="上一首"
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/15 disabled:opacity-35"
          >
            <SkipBack className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={localTracks.length === 0}
            onClick={() => void toggleLocalPlayPause()}
            aria-label={localState.isPlaying ? '暂停' : '播放'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-white shadow hover:bg-sky-400 disabled:opacity-40"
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
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/15 disabled:opacity-35"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void setLocalVolume(localState.volume > 0 ? 0 : 0.8)}
          aria-label={localState.volume > 0 ? '静音' : '恢复音量'}
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 hover:bg-white/15 hover:text-white"
        >
          {localState.volume > 0 ? (
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4 text-rose-300" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* 本地音量 */}
      <label className="flex items-center gap-2 text-[10px] text-white/65">
        <span className="w-8 shrink-0">音量</span>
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

      {/* 曲库管理栏 */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-white/12 pt-2.5">
        {nativeSupported && (
          <button
            type="button"
            disabled={localLoading}
            onClick={() => void pickMusicFolder()}
            className="wb-btn h-7 border border-white/20 bg-white/10 px-2.5 text-[11px] text-white hover:bg-white/20"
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
          className="wb-btn h-7 border border-white/20 bg-white/10 px-2.5 text-[11px] text-white hover:bg-white/20"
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
            className="wb-btn h-7 border border-white/15 bg-white/8 px-2 text-[11px] text-white/80 hover:bg-white/15"
          >
            <RefreshCw className={`h-3 w-3 ${localLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        )}
      </div>

      {localFolders.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {localFolders.map((f) => (
            <span
              key={f.folderId}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/80"
            >
              <span className="max-w-[110px] truncate">{f.displayName}</span>
              <span className="text-white/50 tabular-nums">{f.itemCount}</span>
              <button
                type="button"
                onClick={() => void removeMusicFolder(f.folderId)}
                aria-label={`移除目录 ${f.displayName}`}
                className="text-white/55 hover:text-rose-300"
              >
                <X className="h-2.5 w-2.5" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* 曲目列表 */}
      <div className="wb-scroller max-h-40 space-y-1 overflow-y-auto pr-0.5">
        {localTracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/20 px-3 py-4 text-center text-[11px] text-white/55">
            曲库为空，支持 MP3 / FLAC / M4A / WAV / OGG
          </div>
        ) : (
          localTracks.map((track) => {
            const active = currentLocalTrack?.id === track.id;
            return (
              <div
                key={track.id}
                className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition ${
                  active ? 'bg-sky-500/25 text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void playLocalTrack(track.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate font-medium">{track.title}</div>
                  {track.artist && (
                    <div className="truncate text-[10px] text-white/55">{track.artist}</div>
                  )}
                </button>
                {track.durationMs > 0 && (
                  <span className="shrink-0 text-[10px] text-white/50 tabular-nums">
                    {formatMusicTime(track.durationMs)}
                  </span>
                )}
                {track.source === 'imported' && (
                  <button
                    type="button"
                    onClick={() => void deleteLocalTrack(track)}
                    aria-label={`删除 ${track.title}`}
                    className="shrink-0 p-1 text-white/50 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
