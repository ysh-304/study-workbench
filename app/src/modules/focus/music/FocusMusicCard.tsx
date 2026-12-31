import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  Globe,
  MessageSquareText,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useMusicPlayer } from '../../../context/MusicPlayerContext';
import type { AllowedAppItem } from '../../../types/models';
import { MusicExternalTab } from './MusicExternalTab';
import { MusicLocalTab } from './MusicLocalTab';
import { MusicLyricsPanel } from './MusicLyricsPanel';

interface FocusMusicCardProps {
  glassCardClass: string;
  variant: 'panel' | 'immersive';
  isForceLockActive: boolean;
  allowedApps: AllowedAppItem[];
}

/**
 * 自习室常驻音乐卡片（替代原悬浮弹窗）：
 * - panel：常驻嵌入自习室左栏计时器正下方（自适应浅/深色液态玻璃）
 * - immersive：常驻沉浸全屏计时卡下方（紧凑控播 + 实时歌词，可一键展开完整控播）
 */
export function FocusMusicCard({
  glassCardClass,
  variant,
  isForceLockActive,
  allowedApps,
}: FocusMusicCardProps) {
  const {
    sourceMode,
    setSourceMode,
    isAnyMusicPlaying,
    activeTitle,
    activeArtist,
    activeCoverUrl,
    activeExternalSession,
    preferredExternalAppName,
    onlineLyricsEnabled,
    setOnlineLyricsEnabled,
    showLyrics,
    setShowLyrics,
    ensureWebMusicLoaded,
    toggleActivePlayPause,
    wakeAndPlayExternal,
    skipActiveNext,
    skipActivePrev,
  } = useMusicPlayer();

  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    ensureWebMusicLoaded();
  }, [ensureWebMusicLoaded]);

  const handleImmersiveTogglePlay = () => {
    if (sourceMode === 'external' && !isAnyMusicPlaying && !activeExternalSession?.isPlaying) {
      void wakeAndPlayExternal(isForceLockActive, allowedApps);
      return;
    }
    void toggleActivePlayPause();
  };

  if (variant === 'immersive') {
    const subtitle = activeExternalSession?.isPlaying
      ? activeExternalSession.appName
      : activeArtist ||
        (sourceMode === 'external' ? preferredExternalAppName || '外部音乐' : '本机曲库');

    return (
      <section
        aria-label="自习室音乐卡片"
        className={`${glassCardClass} mt-3 w-full max-w-md space-y-2.5 p-3.5 text-txt`}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border-subtle bg-accent-soft text-accent">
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
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-bold text-txt">
              {activeTitle || (sourceMode === 'external' ? '未在播放' : '暂无本地曲目')}
            </div>
            <div className="truncate text-[10px] text-txt-muted">{subtitle}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void skipActivePrev()}
              aria-label="上一首"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleImmersiveTogglePlay}
              aria-label={isAnyMusicPlaying ? '暂停音乐' : '播放音乐'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-white hover:bg-accent-hover"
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
              className="flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-txt-secondary hover:bg-hover hover:text-txt"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? '收起详情' : '展开音乐详情'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-txt-muted hover:bg-hover hover:text-txt"
            >
              {expanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {showLyrics && !expanded && <MusicLyricsPanel compact />}

        {expanded && (
          <div className="space-y-3 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-elevated p-0.5 text-[11px] font-semibold" role="tablist" aria-label="音源切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'local'}
                  onClick={() => setSourceMode('local')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    sourceMode === 'local' ? 'bg-card text-txt shadow-xs' : 'text-txt-muted hover:text-txt'
                  }`}
                >
                  本机曲库
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'external'}
                  onClick={() => setSourceMode('external')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    sourceMode === 'external' ? 'bg-card text-txt shadow-xs' : 'text-txt-muted hover:text-txt'
                  }`}
                >
                  外部音乐
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowLyrics(!showLyrics)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium ${
                  showLyrics ? 'bg-accent-soft text-accent' : 'bg-elevated text-txt-muted'
                }`}
              >
                <MessageSquareText className="h-3 w-3" aria-hidden="true" />
                <span>歌词</span>
              </button>
            </div>
            {sourceMode === 'local' ? (
              <MusicLocalTab />
            ) : (
              <MusicExternalTab
                isForceLockActive={isForceLockActive}
                allowedApps={allowedApps}
              />
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="自习室常驻音乐播放器"
      className={`${glassCardClass} flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5 text-txt`}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Music2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="text-sm font-bold text-txt">自习音乐</h2>
          {isAnyMusicPlaying && (
            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-xl bg-elevated p-0.5 text-[11px] font-semibold" role="tablist" aria-label="音源切换">
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'local'}
              onClick={() => setSourceMode('local')}
              className={`rounded-lg px-2.5 py-1 transition ${
                sourceMode === 'local' ? 'bg-card text-txt shadow-xs' : 'text-txt-muted hover:text-txt'
              }`}
            >
              本机曲库
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'external'}
              onClick={() => setSourceMode('external')}
              className={`rounded-lg px-2.5 py-1 transition ${
                sourceMode === 'external' ? 'bg-card text-txt shadow-xs' : 'text-txt-muted hover:text-txt'
              }`}
            >
              外部音乐
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOnlineLyricsEnabled(!onlineLyricsEnabled)}
            aria-label={onlineLyricsEnabled ? '关闭联网词库' : '开启联网词库'}
            aria-pressed={onlineLyricsEnabled}
            title={onlineLyricsEnabled ? '联网 LRC 词库：已开启' : '联网 LRC 词库：已关闭'}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold transition ${
              onlineLyricsEnabled
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-border-subtle bg-elevated text-txt-muted hover:text-txt'
            }`}
          >
            <Globe className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">联网词库</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLyrics(!showLyrics)}
            aria-label={showLyrics ? '隐藏实时歌词' : '显示实时歌词'}
            aria-pressed={showLyrics}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold transition ${
              showLyrics
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-border-subtle bg-elevated text-txt-muted hover:text-txt'
            }`}
          >
            <MessageSquareText className="h-3 w-3" aria-hidden="true" />
            <span>歌词</span>
          </button>
        </div>
      </div>

      <div className="wb-scroller min-h-0 flex-1 overflow-y-auto pt-3">
        {sourceMode === 'local' ? (
          <MusicLocalTab />
        ) : (
          <MusicExternalTab
            isForceLockActive={isForceLockActive}
            allowedApps={allowedApps}
          />
        )}
      </div>
    </section>
  );
}
