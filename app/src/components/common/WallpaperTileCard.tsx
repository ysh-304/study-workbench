import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Trash2, Video } from 'lucide-react';
import { TRANSPARENT_VIDEO_POSTER } from '../../core/videoBackdropGuard';

export interface WallpaperTileCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  optimized?: boolean;
  tone?: 'dark' | 'light';
  selected: boolean;
  previewCss?: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  isVideo?: boolean;
  onSelect: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  ariaLabel?: string;
}

/** 统一小方框壁纸预览卡：与内置 6 预览样式一致，兼容图片/GIF/MPKG封面/视频首帧与 CSS 流光 */
export function WallpaperTileCard({
  title,
  subtitle,
  badge,
  optimized = false,
  tone = 'dark',
  selected,
  previewCss,
  imageUrl,
  videoUrl,
  isVideo = false,
  onSelect,
  onDelete,
  deleteLabel,
  ariaLabel,
}: WallpaperTileCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [vidFailed, setVidFailed] = useState(false);
  const [vidReady, setVidReady] = useState(false);

  useEffect(() => {
    setVidFailed(false);
    setVidReady(false);
  }, [videoUrl]);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const showImage = Boolean(imageUrl && !imgFailed);
  const showVideo = Boolean(!showImage && videoUrl && !vidFailed);
  const isLightCss = !showImage && !showVideo && Boolean(previewCss) && tone === 'light';

  return (
    <div
      className={`group relative h-24 overflow-hidden rounded-2xl border transition ${
        selected
          ? 'border-accent ring-2 ring-accent/45'
          : 'border-border-subtle hover:border-border-strong'
      } ${!previewCss ? 'bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950' : ''}`}
      style={previewCss ? { background: previewCss } : undefined}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-label={ariaLabel ?? `应用壁纸 ${title}`}
        className="relative flex h-full w-full flex-col justify-between text-left"
      >
        {showImage && (
          <img
            src={imageUrl ?? ''}
            alt=""
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}

        {showVideo && (
          <video
            src={videoUrl ?? ''}
            poster={TRANSPARENT_VIDEO_POSTER}
            muted
            playsInline
            preload="metadata"
            onLoadedData={(e) => {
              setVidReady(true);
              const el = e.currentTarget;
              try {
                if (el.currentTime === 0 && Number.isFinite(el.duration) && el.duration > 0.2) {
                  el.currentTime = 0.1;
                }
                el.pause();
              } catch {
                // ignore seek errors on non-seekable blobs
              }
            }}
            onError={() => setVidFailed(true)}
            className={`wb-bg-video absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
              vidReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {!showImage && !showVideo && !previewCss && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white/45">
            {isVideo ? (
              <Video className="h-6 w-6" aria-hidden="true" />
            ) : (
              <ImageIcon className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
        )}

        {!previewCss && (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/78 via-black/15 to-black/10" />
        )}

        <div className="relative z-10 flex w-full items-center justify-between gap-1 p-2.5 pb-0">
          <div className="flex min-w-0 items-center gap-1">
            {badge && (
              <span
                className={`inline-flex max-w-full items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                  isLightCss
                    ? 'bg-slate-900/12 text-slate-900'
                    : 'bg-black/45 text-white'
                }`}
              >
                {isVideo && <Video className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
                <span className="truncate">{badge}</span>
              </span>
            )}
            {optimized && isVideo && (
              <span className="shrink-0 rounded-full bg-emerald-500/85 px-1.5 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
                已优化
              </span>
            )}
          </div>

          {selected && (
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-white shadow">
              <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
            </span>
          )}
        </div>

        <div className={`relative z-10 w-full p-2.5 pt-0 ${onDelete ? 'pr-9' : ''}`}>
          <div
            className={`truncate text-xs font-bold ${
              isLightCss ? 'text-slate-900' : 'text-white'
            }`}
          >
            {title}
          </div>
          {subtitle && (
            <div
              className={`truncate text-[10px] tabular-nums ${
                isLightCss ? 'text-slate-700' : 'text-white/75'
              }`}
            >
              {subtitle}
            </div>
          )}
        </div>
      </button>

      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={deleteLabel ?? `删除 ${title}`}
          className="absolute bottom-2 right-2 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-rose-200 transition hover:bg-rose-600 hover:text-white"
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
