import { useEffect, useRef } from 'react';
import { FileText, Loader2, RefreshCw, Repeat } from 'lucide-react';
import { findActiveLyricIndex, formatLyricsSourceLabel } from '../../../core/lyrics';
import { useMusicClock, useMusicPlayer } from '../../../context/MusicPlayerContext';

interface MusicLyricsPanelProps {
  compact?: boolean;
}

/**
 * 双通道实时歌词面板：
 * - 支持多行同步 LRC（点击跳进度、自动居中、手动滑动暂停回弹 4s）、纯文本与外部状态栏逐句实时
 * - 滚动容器启用 `.wb-lyrics-scroll` 动态上下渐隐遮罩（自适应浅/深色主题）
 */
export function MusicLyricsPanel({ compact = false }: MusicLyricsPanelProps) {
  const {
    nativeSupported,
    sourceMode,
    currentLocalTrack,
    activeExternalSession,
    onlineLyricsEnabled,
    lyrics,
    seekLocal,
    controlExternal,
    importLyricsForLocalTrack,
    retryOnlineLyrics,
    adjustLyricOffset,
    togglePreferStatusBar,
  } = useMusicPlayer();
  const { positionMs } = useMusicClock();

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLElement>>(new Map());
  const userScrollUntilRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeIdx =
    lyrics.displayMode === 'synced'
      ? findActiveLyricIndex(lyrics.lines, positionMs, lyrics.offsetMs)
      : -1;

  useEffect(() => {
    if (lyrics.displayMode !== 'synced' || activeIdx < 0) return;
    if (Date.now() < userScrollUntilRef.current) return;
    const container = scrollerRef.current;
    const target = lineRefs.current.get(activeIdx);
    if (!container || !target) return;
    const nextTop = target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
  }, [activeIdx, lyrics.displayMode]);

  const handleManualScroll = () => {
    userScrollUntilRef.current = Date.now() + 4000;
  };

  const canSeekActive =
    sourceMode === 'local'
      ? Boolean(currentLocalTrack)
      : Boolean(activeExternalSession?.canSeek);

  const handleSeekLine = (timeMs: number) => {
    if (!canSeekActive) return;
    const target = Math.max(0, timeMs - lyrics.offsetMs);
    if (sourceMode === 'local') void seekLocal(target);
    else void controlExternal('seek', target);
  };

  const showDualSwitch = lyrics.hasTimestamps && lyrics.statusBarActive;
  const sourceLabel = formatLyricsSourceLabel(lyrics.source);
  const heightClass = compact ? 'h-[92px]' : 'h-[172px]';

  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-border-subtle bg-elevated/60 p-2.5">
      {/* 顶部控制小栏 */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-txt-muted">
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">
              {lyrics.loading ? '匹配中…' : sourceLabel}
            </span>
            {showDualSwitch && (
              <button
                type="button"
                onClick={togglePreferStatusBar}
                className="inline-flex items-center gap-0.5 rounded-full border border-border-subtle bg-card px-2 py-0.5 font-medium text-txt-secondary hover:bg-hover"
              >
                <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{lyrics.displayMode === 'status-bar' ? '切多行 LRC' : '切状态栏'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {lyrics.displayMode === 'synced' && (
              <>
                <button
                  type="button"
                  onClick={() => adjustLyricOffset(-500)}
                  aria-label="歌词延后 0.5 秒"
                  className="rounded-md border border-border-subtle bg-card px-1.5 py-0.5 font-medium text-txt-secondary hover:bg-hover tabular-nums"
                >
                  -0.5s
                </button>
                <button
                  type="button"
                  onClick={() => adjustLyricOffset(500)}
                  aria-label="歌词提前 0.5 秒"
                  className="rounded-md border border-border-subtle bg-card px-1.5 py-0.5 font-medium text-txt-secondary hover:bg-hover tabular-nums"
                >
                  +0.5s
                </button>
              </>
            )}
            {sourceMode === 'local' && currentLocalTrack && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (nativeSupported) void importLyricsForLocalTrack();
                    else fileInputRef.current?.click();
                  }}
                  aria-label="导入 LRC 歌词"
                  className="inline-flex items-center gap-0.5 rounded-md border border-border-subtle bg-card px-1.5 py-0.5 font-medium text-txt-secondary hover:bg-hover"
                >
                  <FileText className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>.lrc</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".lrc,.txt,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    void importLyricsForLocalTrack(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </>
            )}
            {nativeSupported && onlineLyricsEnabled && (currentLocalTrack || activeExternalSession?.title) && (
              <button
                type="button"
                onClick={retryOnlineLyrics}
                aria-label="联网重新匹配歌词"
                className="inline-flex items-center gap-0.5 rounded-md border border-border-subtle bg-card px-1.5 py-0.5 font-medium text-txt-secondary hover:bg-hover"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${lyrics.loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>匹配</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 歌词展示主体 */}
      {lyrics.displayMode === 'status-bar' ? (
        <div className={`flex ${heightClass} flex-col items-center justify-center gap-1.5 px-2 text-center`}>
          {lyrics.statusBarPrevLine && !compact && (
            <p className="line-clamp-1 text-[11px] text-txt-muted">{lyrics.statusBarPrevLine}</p>
          )}
          <p className="line-clamp-2 text-sm font-bold leading-snug text-accent">
            {lyrics.statusBarLine}
          </p>
          {compact && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
              状态栏实时
            </span>
          )}
        </div>
      ) : lyrics.displayMode === 'synced' ? (
        <div
          ref={scrollerRef}
          onWheel={handleManualScroll}
          onTouchMove={handleManualScroll}
          className={`wb-lyrics-scroll wb-scroller relative ${heightClass} space-y-1.5 px-2 py-6 text-center`}
        >
          {lyrics.lines.map((line, idx) => {
            const isActive = idx === activeIdx;
            return (
              <button
                key={`${line.timeMs}-${idx}`}
                type="button"
                ref={(el) => {
                  if (el) lineRefs.current.set(idx, el);
                  else lineRefs.current.delete(idx);
                }}
                onClick={() => handleSeekLine(line.timeMs)}
                disabled={!canSeekActive}
                className={`block w-full rounded-lg px-1.5 py-0.5 transition ${
                  isActive
                    ? 'text-[13px] font-bold text-accent'
                    : 'text-[11px] font-medium text-txt-muted hover:text-txt'
                } disabled:cursor-default`}
              >
                <div className="leading-snug">{line.text}</div>
                {line.translation && (
                  <div className={`mt-0.5 text-[10px] leading-snug ${isActive ? 'text-txt-secondary' : 'opacity-75'}`}>
                    {line.translation}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : lyrics.displayMode === 'plain' ? (
        <div className={`wb-lyrics-scroll wb-scroller ${heightClass} px-2 py-2 text-center`}>
          <p className="whitespace-pre-line text-xs leading-relaxed text-txt-secondary">
            {lyrics.plainText}
          </p>
        </div>
      ) : (
        <div className={`flex ${heightClass} flex-col items-center justify-center gap-1.5 px-3 text-center text-[11px] leading-relaxed text-txt-muted`}>
          {lyrics.loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>正在匹配实时歌词…</span>
            </>
          ) : sourceMode === 'local' ? (
            <>
              <span>暂无歌词</span>
              <span className="text-[10px]">支持同目录 .lrc、MP3/FLAC/M4A 内嵌或点右上角导入</span>
            </>
          ) : (
            <>
              <span>暂无实时歌词</span>
              <span className="text-[10px]">
                {onlineLyricsEnabled
                  ? '播放后自动联网匹配，也可在音乐 App 开启「状态栏歌词」'
                  : '已关闭联网词库；可在音乐 App 开启「状态栏歌词」'}
              </span>
            </>
          )}
        </div>
      )}

      {lyrics.offsetMs !== 0 && !compact && (
        <div className="text-right text-[10px] text-txt-muted tabular-nums">
          偏移 {lyrics.offsetMs > 0 ? `+${(lyrics.offsetMs / 1000).toFixed(1)}` : (lyrics.offsetMs / 1000).toFixed(1)}s
        </div>
      )}
    </div>
  );
}
