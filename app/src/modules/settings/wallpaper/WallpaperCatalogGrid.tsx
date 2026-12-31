import { useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import {
  BUILTIN_THEME_WALLPAPERS,
  WALLPAPER_FILE_ACCEPT,
  getOriginBadgeLabel,
} from '../../../core/wallpapers';
import type {
  GlobalWallpaperSource,
  MediaBlobRecord,
  NativeWallpaperItem,
} from '../../../types/models';
import { formatBytes } from '../../../utils/dateStats';
import { WallpaperTileCard } from '../../../components/common/WallpaperTileCard';

export const MAX_INLINE_GIF_PREVIEW_BYTES = 4 * 1024 * 1024;

type BuiltinWallpaperCard = (typeof BUILTIN_THEME_WALLPAPERS)[number] & {
  title: string;
  category: 'builtin';
};

type NativeWallpaperCard = NativeWallpaperItem & {
  category: 'local';
};

type LocalBlobWallpaperCard = MediaBlobRecord & {
  title: string;
  category: 'local';
};

interface WallpaperCatalogGridProps {
  showBuiltinSection: boolean;
  showLocalSection: boolean;
  builtinFiltered: BuiltinWallpaperCard[];
  nativeFiltered: NativeWallpaperCard[];
  localFiltered: LocalBlobWallpaperCard[];
  mediaUrlMap: Map<string, string>;
  selectedSource: GlobalWallpaperSource;
  selectedId: string;
  query: string;
  nativeSupported: boolean;
  transcodeActive: boolean;
  onSelect: (source: GlobalWallpaperSource, id: string) => void;
  onImportNative: () => void;
  onImportLocalFile: (file?: File) => void;
  onDeleteNative: (id: string) => void;
  onDeleteLocalBlob: (id: string) => void;
}

/** 分区 1（内置轻量流光壁纸）与分区 2（本地原生/Web 壁纸与 MPKG 导入） */
export function WallpaperCatalogGrid({
  showBuiltinSection,
  showLocalSection,
  builtinFiltered,
  nativeFiltered,
  localFiltered,
  mediaUrlMap,
  selectedSource,
  selectedId,
  query,
  nativeSupported,
  transcodeActive,
  onSelect,
  onImportNative,
  onImportLocalFile,
  onDeleteNative,
  onDeleteLocalBlob,
}: WallpaperCatalogGridProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportClick = () => {
    if (nativeSupported) {
      onImportNative();
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <>
      {showBuiltinSection && builtinFiltered.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-txt">开箱即用 · 轻量流光壁纸</h2>
              <p className="text-[11px] text-txt-muted">零进程 · 低占用 · 支持柔和动态微光</p>
            </div>
            <span className="text-[11px] text-txt-muted tabular-nums">
              {builtinFiltered.length} 款
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {builtinFiltered.map((item) => (
              <WallpaperTileCard
                key={item.id}
                title={item.name}
                badge={item.tag}
                tone={item.tone}
                previewCss={item.previewCss}
                selected={selectedSource === 'builtin' && selectedId === item.id}
                ariaLabel={`应用内置壁纸 ${item.name}`}
                onSelect={() => onSelect('builtin', item.id)}
              />
            ))}
          </div>
        </section>
      )}

      {showLocalSection && (
        <section className="space-y-2.5 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-txt">本地壁纸与 MPKG 导入</h2>
              <p className="text-[11px] text-txt-muted">
                {nativeSupported
                  ? '原生私有仓库存储（不限 80 MB），导入自动探测并用内置 FFmpeg 转码为 WebView 兼容 H.264'
                  : '支持 MP4 / WebM / MOV / MKV / GIF / WebP / 图片及 .mpkg / .pkg 壁纸包'}
              </p>
            </div>
            <button
              type="button"
              disabled={transcodeActive}
              onClick={handleImportClick}
              className="wb-btn wb-btn-outline h-8 px-3 text-xs"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{transcodeActive ? '处理中…' : '导入媒体'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={WALLPAPER_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                onImportLocalFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          {nativeFiltered.length === 0 && localFiltered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-strong px-4 py-4 text-center text-xs text-txt-muted">
              {query ? '没有匹配的本地壁纸。' : '尚未导入本地图片、动态视频或 .mpkg 壁纸包。'}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {nativeFiltered.map((item) => {
                const isVideo = item.mediaKind === 'video';
                const isAnimatedGif =
                  (item.originTag === 'local-gif' || item.originTag === 'mpkg-gif') &&
                  item.sizeBytes <= MAX_INLINE_GIF_PREVIEW_BYTES;
                return (
                  <WallpaperTileCard
                    key={item.id}
                    title={item.title}
                    subtitle={formatBytes(item.sizeBytes)}
                    badge={getOriginBadgeLabel(item.originTag, item.mediaKind)}
                    optimized={item.optimized}
                    isVideo={isVideo}
                    imageUrl={isAnimatedGif ? item.mediaUrl : item.thumbUrl}
                    videoUrl={isVideo && !item.thumbUrl ? item.mediaUrl : null}
                    selected={selectedSource === 'local' && selectedId === item.id}
                    ariaLabel={`应用本地壁纸 ${item.title}`}
                    deleteLabel={`删除 ${item.title}`}
                    onSelect={() => onSelect('local', item.id)}
                    onDelete={() => onDeleteNative(item.id)}
                  />
                );
              })}
              {localFiltered.map((item) => {
                const isVideo = item.kind === 'wallpaper-video';
                const blobUrl = mediaUrlMap.get(item.id) ?? null;
                const badge = getOriginBadgeLabel(item.originTag, isVideo ? 'video' : 'image');
                return (
                  <WallpaperTileCard
                    key={item.id}
                    title={item.name}
                    subtitle={formatBytes(item.sizeBytes)}
                    badge={badge}
                    isVideo={isVideo}
                    imageUrl={item.thumbDataUrl ?? (!isVideo ? blobUrl : null)}
                    videoUrl={isVideo && !item.thumbDataUrl ? blobUrl : null}
                    selected={selectedSource === 'local' && selectedId === item.id}
                    ariaLabel={`应用本地壁纸 ${item.name}`}
                    deleteLabel={`删除 ${item.name}`}
                    onSelect={() => onSelect('local', item.id)}
                    onDelete={() => onDeleteLocalBlob(item.id)}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}
    </>
  );
}
