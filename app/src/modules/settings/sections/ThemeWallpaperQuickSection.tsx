import { useMemo } from 'react';
import { Palette, Sparkles } from 'lucide-react';
import { ACCENT_PRESETS } from '../../../core/themes';
import {
  BUILTIN_THEME_WALLPAPERS,
  describeGlobalWallpaper,
  getOriginBadgeLabel,
} from '../../../core/wallpapers';
import type {
  AccentPreset,
  FolderWallpaperItem,
  GlobalWallpaperSettings,
  GlobalWallpaperSource,
  MediaBlobRecord,
  NativeWallpaperItem,
  ThemeMode,
} from '../../../types/models';
import { WallpaperTileCard } from '../../../components/common/WallpaperTileCard';

interface ThemeWallpaperQuickSectionProps {
  theme: ThemeMode;
  accentColor: AccentPreset;
  effectiveTheme: 'light' | 'dark';
  wallpaper: GlobalWallpaperSettings;
  nativeWallpapers: NativeWallpaperItem[];
  mediaBlobs: MediaBlobRecord[];
  mediaUrlMap: Map<string, string>;
  folderWallpapers: FolderWallpaperItem[];
  isForceLockActive: boolean;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeAccent: (accentColor: AccentPreset) => void;
  onSelectWallpaper: (source: GlobalWallpaperSource, id: string) => void;
  onOpenStudio: () => void;
}

const MAX_QUICK_WALLPAPERS = 6;
const MAX_INLINE_GIF_PREVIEW_BYTES = 4 * 1024 * 1024;

/** 主题、强调色与全局壁纸快捷预览网格（最多 6 格） */
export function ThemeWallpaperQuickSection({
  theme,
  accentColor,
  effectiveTheme,
  wallpaper: wp,
  nativeWallpapers,
  mediaBlobs,
  mediaUrlMap,
  folderWallpapers,
  isForceLockActive,
  onChangeTheme,
  onChangeAccent,
  onSelectWallpaper,
  onOpenStudio,
}: ThemeWallpaperQuickSectionProps) {
  const wpActive = wp.source !== 'none';
  const wpLabel = useMemo(
    () => describeGlobalWallpaper(wp, mediaBlobs, folderWallpapers, nativeWallpapers),
    [folderWallpapers, mediaBlobs, nativeWallpapers, wp],
  );

  const quickWallpapers = useMemo(() => {
    const nativeItems = nativeWallpapers.map((item) => {
      const isVideo = item.mediaKind === 'video';
      const isAnimatedGif =
        (item.originTag === 'local-gif' || item.originTag === 'mpkg-gif') &&
        item.sizeBytes <= MAX_INLINE_GIF_PREVIEW_BYTES;
      return {
        key: `local:${item.id}`,
        source: 'local' as GlobalWallpaperSource,
        id: item.id,
        title: item.title,
        badge: getOriginBadgeLabel(item.originTag, item.mediaKind),
        optimized: item.optimized,
        isVideo,
        tone: 'dark' as const,
        previewCss: undefined as string | undefined,
        imageUrl: isAnimatedGif ? item.mediaUrl : item.thumbUrl,
        videoUrl: isVideo && !item.thumbUrl ? item.mediaUrl : null,
      };
    });

    const localItems = mediaBlobs
      .filter((m) => m.kind === 'wallpaper-image' || m.kind === 'wallpaper-video')
      .map((m) => {
        const isVideo = m.kind === 'wallpaper-video';
        const url = mediaUrlMap.get(m.id) ?? null;
        return {
          key: `local:${m.id}`,
          source: 'local' as GlobalWallpaperSource,
          id: m.id,
          title: m.name,
          badge: getOriginBadgeLabel(m.originTag, isVideo ? 'video' : 'image'),
          optimized: false,
          isVideo,
          tone: 'dark' as const,
          previewCss: undefined as string | undefined,
          imageUrl: m.thumbDataUrl ?? (!isVideo ? url : null),
          videoUrl: isVideo && !m.thumbDataUrl ? url : null,
        };
      });

    const folderItems = folderWallpapers.map((item) => {
      const isAnimatedGif =
        (item.originTag === 'folder-gif' || item.originTag === 'mpkg-gif') &&
        item.sizeBytes <= MAX_INLINE_GIF_PREVIEW_BYTES;
      return {
        key: `folder:${item.id}`,
        source: 'folder' as GlobalWallpaperSource,
        id: item.id,
        title: item.title,
        badge: getOriginBadgeLabel(item.originTag, item.mediaKind),
        optimized: Boolean(item.optimized),
        isVideo: item.mediaKind === 'video',
        tone: 'dark' as const,
        previewCss: undefined as string | undefined,
        imageUrl: isAnimatedGif ? item.mediaUrl : item.thumbUrl,
        videoUrl: null as string | null,
      };
    });

    const builtinItems = BUILTIN_THEME_WALLPAPERS.map((item) => ({
      key: `builtin:${item.id}`,
      source: 'builtin' as GlobalWallpaperSource,
      id: item.id,
      title: item.name,
      badge: item.tag,
      optimized: false,
      isVideo: false,
      tone: item.tone,
      previewCss: item.previewCss,
      imageUrl: null as string | null,
      videoUrl: null as string | null,
    }));

    const all = [...nativeItems, ...localItems, ...folderItems, ...builtinItems];
    const activeKey = `${wp.source}:${wp.selectedId}`;
    const activeIdx = all.findIndex((item) => item.key === activeKey);
    if (activeIdx >= MAX_QUICK_WALLPAPERS) {
      const [hit] = all.splice(activeIdx, 1);
      all.unshift(hit);
    }
    return { items: all.slice(0, MAX_QUICK_WALLPAPERS), total: all.length };
  }, [folderWallpapers, mediaBlobs, mediaUrlMap, nativeWallpapers, wp.selectedId, wp.source]);

  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="flex shrink-0 items-center gap-2 text-sm font-bold text-txt">
        <Palette className="h-4 w-4 text-accent" aria-hidden="true" />
        <span>主题与强调色</span>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-4 overflow-y-auto pt-3">
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['light', '浅色'],
            ['dark', '深色'],
            ['system', '跟随系统'],
          ] as Array<[ThemeMode, string]>
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => onChangeTheme(mode)}
            className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
              theme === mode
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border-subtle bg-elevated text-txt-secondary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ACCENT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChangeAccent(preset.id)}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              accentColor === preset.id
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border-subtle bg-elevated text-txt-secondary'
            }`}
          >
            <span
              className="h-4 w-4 shrink-0 rounded-full"
              style={{ backgroundColor: preset.swatch }}
            />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl border border-border-subtle bg-elevated/70 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles
                className={`h-3.5 w-3.5 shrink-0 ${wpActive ? 'text-accent' : 'text-txt-muted'}`}
                aria-hidden="true"
              />
              <span className="text-xs font-bold text-txt">全局壁纸与液态玻璃</span>
              <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                {wpActive ? (effectiveTheme === 'dark' ? '深色玻璃' : '浅色玻璃') : '纯色'}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-txt-muted">{wpLabel}</div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {wpActive && (
              <button
                type="button"
                disabled={wp.source === 'system-live' && isForceLockActive}
                onClick={() => onSelectWallpaper('none', '')}
                className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
              >
                恢复纯色
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStudio}
              className="wb-btn wb-btn-primary h-8 px-3 text-xs"
            >
              {quickWallpapers.total > MAX_QUICK_WALLPAPERS
                ? `全部壁纸库（${quickWallpapers.total}）`
                : '打开壁纸库'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {quickWallpapers.items.map((item) => (
            <WallpaperTileCard
              key={item.key}
              title={item.title}
              badge={item.badge}
              optimized={item.optimized}
              tone={item.tone}
              isVideo={item.isVideo}
              previewCss={item.previewCss}
              imageUrl={item.imageUrl}
              videoUrl={item.videoUrl}
              selected={wp.source === item.source && wp.selectedId === item.id}
              ariaLabel={`快捷应用壁纸 ${item.title}`}
              onSelect={() => onSelectWallpaper(item.source, item.id)}
            />
          ))}
        </div>
      </div>
      </div>
    </section>
  );
}
