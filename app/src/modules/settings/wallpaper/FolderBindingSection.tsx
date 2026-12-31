import { FolderOpen, RefreshCw, X } from 'lucide-react';
import { getOriginBadgeLabel } from '../../../core/wallpapers';
import type {
  FolderWallpaperItem,
  GlobalWallpaperSource,
  WallpaperFolderBinding,
} from '../../../types/models';
import { formatBytes } from '../../../utils/dateStats';
import { WallpaperTileCard } from '../../../components/common/WallpaperTileCard';
import { MAX_INLINE_GIF_PREVIEW_BYTES } from './WallpaperCatalogGrid';

interface FolderBindingSectionProps {
  folderBindings: WallpaperFolderBinding[];
  folderFiltered: Array<FolderWallpaperItem & { category: 'folder' }>;
  folderLoading: boolean;
  systemSupported: boolean;
  skippedScenesTotal: number;
  selectedSource: GlobalWallpaperSource;
  selectedId: string;
  onRefresh: () => void;
  onPickFolder: () => void;
  onRemoveFolder: (folderId: string) => void;
  onSelect: (source: GlobalWallpaperSource, id: string) => void;
}

/** 分区 3：Android SAF 公共文件夹绑定、3 层扫描说明与结果网格 */
export function FolderBindingSection({
  folderBindings,
  folderFiltered,
  folderLoading,
  systemSupported,
  skippedScenesTotal,
  selectedSource,
  selectedId,
  onRefresh,
  onPickFolder,
  onRemoveFolder,
  onSelect,
}: FolderBindingSectionProps) {
  return (
    <section className="space-y-2.5 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold text-txt">公共文件夹 · 兼容 .mpkg 与 Steam 目录</h2>
          <p className="text-[11px] text-txt-muted">
            自动深度扫描 3 层，支持 .mpkg / .pkg 零复制切片、视频、GIF 与图片
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {folderBindings.length > 0 && (
            <button
              type="button"
              disabled={folderLoading}
              onClick={onRefresh}
              className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${folderLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
          )}
          <button
            type="button"
            disabled={folderLoading}
            onClick={onPickFolder}
            className="wb-btn wb-btn-outline h-8 px-3 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{folderLoading ? '扫描中…' : '选择文件夹'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-elevated/70 px-3 py-2 text-[11px] leading-relaxed text-txt-secondary">
        说明：Android 11–15 沙盒硬性隔离{' '}
        <code className="rounded bg-card px-1 py-0.5 text-[10px]">
          /Android/data/io.wallpaperengine.weclient/
        </code>
        ，第三方应用无法直接读取。请将 .mpkg 壁纸包、视频、GIF 或电脑 Steam 目录拷入{' '}
        <strong className="font-semibold text-txt">Download/壁纸/</strong> 等公共目录后再授权扫描。
      </div>

      {folderBindings.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {folderBindings.map((b) => (
            <span
              key={b.folderId}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-elevated px-2.5 py-1 text-[11px] text-txt"
            >
              <FolderOpen className="h-3 w-3 text-accent" aria-hidden="true" />
              <span>{b.displayName}</span>
              <span className="text-txt-muted tabular-nums">{b.itemCount}</span>
              <button
                type="button"
                onClick={() => onRemoveFolder(b.folderId)}
                aria-label={`移除目录 ${b.displayName}`}
                className="text-txt-muted hover:text-rose-500"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      {skippedScenesTotal > 0 && (
        <div className="text-[11px] text-amber-600 dark:text-amber-400">
          已跳过 {skippedScenesTotal}{' '}
          个无可用视频/图片的纯 3D 着色器场景包，此类场景请使用下方「系统动态壁纸透传」。
        </div>
      )}

      {folderFiltered.length > 0 ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {folderFiltered.map((item) => {
            const isAnimatedGif =
              (item.originTag === 'folder-gif' || item.originTag === 'mpkg-gif') &&
              item.sizeBytes <= MAX_INLINE_GIF_PREVIEW_BYTES;
            const previewImg = isAnimatedGif ? item.mediaUrl : item.thumbUrl;
            return (
              <WallpaperTileCard
                key={item.id}
                title={item.title}
                subtitle={item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : undefined}
                badge={getOriginBadgeLabel(item.originTag, item.mediaKind)}
                optimized={Boolean(item.optimized)}
                isVideo={item.mediaKind === 'video'}
                imageUrl={previewImg}
                selected={selectedSource === 'folder' && selectedId === item.id}
                ariaLabel={`应用文件夹壁纸 ${item.title}`}
                onSelect={() => onSelect('folder', item.id)}
              />
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border-strong px-4 py-4 text-center text-xs text-txt-muted">
          {systemSupported
            ? folderBindings.length === 0
              ? '尚未绑定公共壁纸目录。'
              : '未在已绑定目录中发现匹配的媒体文件或可解析的 .mpkg 包。'
            : '文件夹 SAF 扫描仅在 Android 真机 APK 中可用；当前 Web 预览请使用上方「本地导入」（同样支持 .mpkg / GIF / 视频）。'}
        </div>
      )}
    </section>
  );
}
