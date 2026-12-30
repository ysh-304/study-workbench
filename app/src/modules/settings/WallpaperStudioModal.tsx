import { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderOpen,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  BUILTIN_THEME_WALLPAPERS,
  DEFAULT_WALLPAPER_SETTINGS,
  describeGlobalWallpaper,
  filterWallpaperItems,
  makeFavoriteKey,
} from '../../core/wallpapers';
import { useFocusState } from '../../context/FocusContext';
import { useWorkbench } from '../../context/WorkbenchContext';
import type { WallpaperCatalogTab } from '../../types/models';
import { formatBytes } from '../../utils/dateStats';
import { ModalDialog } from '../../components/common/ModalDialog';

interface WallpaperStudioModalProps {
  open: boolean;
  onClose: () => void;
}

const CATALOG_TABS: Array<{ id: WallpaperCatalogTab; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'builtin', label: '内置' },
  { id: 'local', label: '本地' },
  { id: 'folder', label: '文件夹' },
  { id: 'system', label: '系统壁纸' },
  { id: 'favorites', label: '★ 收藏' },
];

export function WallpaperStudioModal({ open, onClose }: WallpaperStudioModalProps) {
  const {
    settings,
    effectiveTheme,
    mediaBlobs,
    mediaUrlMap,
    folderBindings,
    folderWallpapers,
    folderLoading,
    systemWallpaperStatus,
    updateWallpaper,
    selectGlobalWallpaper,
    toggleWallpaperFavorite,
    importMediaFile,
    deleteMediaBlob,
    pickWallpaperFolder,
    refreshWallpaperFolders,
    removeWallpaperFolder,
    openWallpaperEngine,
    openLiveWallpaperChooser,
  } = useWorkbench();
  const { isForceLockActive } = useFocusState();

  const [tab, setTab] = useState<WallpaperCatalogTab>('all');
  const [query, setQuery] = useState('');
  const [romHelpOpen, setRomHelpOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const wp = settings.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS;
  const favSet = useMemo(() => new Set(wp.favorites), [wp.favorites]);
  const isGlassActive = wp.source !== 'none';

  const currentLabel = describeGlobalWallpaper(wp, mediaBlobs, folderWallpapers);

  const localWallpapers = useMemo(
    () =>
      mediaBlobs.filter(
        (m) => m.kind === 'wallpaper-image' || m.kind === 'wallpaper-video',
      ),
    [mediaBlobs],
  );

  const builtinFiltered = useMemo(
    () =>
      filterWallpaperItems(
        BUILTIN_THEME_WALLPAPERS.map((item) => ({
          ...item,
          title: item.name,
          category: 'builtin' as const,
          favKey: makeFavoriteKey('builtin', item.id),
        })),
        tab,
        query,
        wp.favorites,
      ),
    [query, tab, wp.favorites],
  );

  const localFiltered = useMemo(
    () =>
      filterWallpaperItems(
        localWallpapers.map((item) => ({
          ...item,
          title: item.name,
          category: 'local' as const,
          favKey: makeFavoriteKey('local', item.id),
        })),
        tab,
        query,
        wp.favorites,
      ),
    [localWallpapers, query, tab, wp.favorites],
  );

  const folderFiltered = useMemo(
    () =>
      filterWallpaperItems(
        folderWallpapers.map((item) => ({
          ...item,
          category: 'folder' as const,
          favKey: makeFavoriteKey('folder', item.id),
        })),
        tab,
        query,
        wp.favorites,
      ),
    [folderWallpapers, query, tab, wp.favorites],
  );

  const skippedScenesTotal = useMemo(
    () => folderBindings.reduce((sum, b) => sum + b.skippedSceneCount, 0),
    [folderBindings],
  );

  const handleImportLocal = async (file?: File) => {
    if (!file) return;
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name);
    const record = await importMediaFile(file, isVideo ? 'wallpaper-video' : 'wallpaper-image');
    if (record) {
      await selectGlobalWallpaper('local', record.id, { isForceLockActive });
    }
  };

  const showBuiltinSection =
    tab === 'all' || tab === 'builtin' || (tab === 'favorites' && builtinFiltered.length > 0);
  const showLocalSection =
    tab === 'all' || tab === 'local' || (tab === 'favorites' && localFiltered.length > 0);
  const showFolderSection =
    tab === 'all' || tab === 'folder' || (tab === 'favorites' && folderFiltered.length > 0);
  const showSystemSection = tab === 'all' || tab === 'system';

  const favoritesEmpty =
    tab === 'favorites' &&
    builtinFiltered.length === 0 &&
    localFiltered.length === 0 &&
    folderFiltered.length === 0;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="全局壁纸与液态玻璃"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {/* 当前状态与恢复纯色 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-elevated/70 px-3.5 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate font-semibold text-txt">{currentLabel}</span>
            <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent">
              {isGlassActive
                ? effectiveTheme === 'dark'
                  ? '深色液态玻璃'
                  : '浅色液态玻璃'
                : '纯色模式'}
            </span>
          </div>
          {isGlassActive && (
            <button
              type="button"
              disabled={wp.source === 'system-live' && isForceLockActive}
              onClick={() => void selectGlobalWallpaper('none', '', { isForceLockActive })}
              className="wb-btn wb-btn-outline h-7 px-2.5 text-[11px]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>恢复纯色</span>
            </button>
          )}
        </div>

        {/* 搜索与分类 Tab */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-txt-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索壁纸标题..."
              aria-label="搜索壁纸标题"
              className="wb-input h-9 pl-9 pr-8 text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-txt-muted hover:text-txt"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="壁纸分类">
            {CATALOG_TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-accent bg-accent text-white'
                      : 'border-border-subtle bg-elevated text-txt-secondary hover:text-txt'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {favoritesEmpty && (
          <div className="rounded-2xl border border-dashed border-border-strong px-4 py-8 text-center text-xs text-txt-muted">
            暂无收藏壁纸，点击任意壁纸右上角星标即可收藏。
          </div>
        )}

        {/* 1. 开箱即用 · 内置轻量壁纸 */}
        {showBuiltinSection && builtinFiltered.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-txt">开箱即用 · 轻量流光壁纸</h2>
                <p className="text-[11px] text-txt-muted">零进程 · 低占用 · 支持柔和动态微光</p>
              </div>
              <span className="text-[11px] text-txt-muted tabular-nums">{builtinFiltered.length} 款</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {builtinFiltered.map((item) => {
                const selected = wp.source === 'builtin' && wp.selectedId === item.id;
                const fav = favSet.has(item.favKey);
                return (
                  <div
                    key={item.id}
                    className={`group relative h-24 overflow-hidden rounded-2xl border transition ${
                      selected
                        ? 'border-accent ring-2 ring-accent/45'
                        : 'border-border-subtle hover:border-border-strong'
                    }`}
                    style={{ background: item.previewCss }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void selectGlobalWallpaper('builtin', item.id, { isForceLockActive })
                      }
                      aria-label={`应用内置壁纸 ${item.name}`}
                      className="flex h-full w-full flex-col justify-between p-2.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.tone === 'light'
                              ? 'bg-slate-900/12 text-slate-900'
                              : 'bg-white/18 text-white'
                          }`}
                        >
                          {item.tag}
                        </span>
                        {selected && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow">
                            <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-xs font-bold ${
                          item.tone === 'light' ? 'text-slate-900' : 'text-white'
                        }`}
                      >
                        {item.name}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleWallpaperFavorite(item.favKey)}
                      aria-label={fav ? `取消收藏 ${item.name}` : `收藏 ${item.name}`}
                      className={`absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full transition ${
                        fav
                          ? 'bg-amber-400/90 text-slate-950'
                          : 'bg-black/30 text-white/80 hover:bg-black/50'
                      }`}
                    >
                      <Star className={`h-3 w-3 ${fav ? 'fill-current' : ''}`} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 2. 本地图片 / 动态视频 */}
        {showLocalSection && (
          <section className="space-y-2.5 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-txt">本地图片 / 动态视频</h2>
                <p className="text-[11px] text-txt-muted">支持 MP4 / WebM / MOV / MKV / GIF / WebP</p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="wb-btn wb-btn-outline h-8 px-3 text-xs"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>导入媒体</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv,.m4v,.gif,.webp,.avif"
                className="hidden"
                onChange={(e) => {
                  void handleImportLocal(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            {localFiltered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border-strong px-4 py-4 text-center text-xs text-txt-muted">
                {query ? '没有匹配的本地壁纸。' : '尚未导入本地图片或动态视频（上限 80 MB）。'}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {localFiltered.map((item) => {
                  const selected = wp.source === 'local' && wp.selectedId === item.id;
                  const fav = favSet.has(item.favKey);
                  const url = mediaUrlMap.get(item.id) ?? '';
                  const isVideo = item.kind === 'wallpaper-video';
                  return (
                    <div
                      key={item.id}
                      className={`relative h-24 overflow-hidden rounded-2xl border bg-slate-900 transition ${
                        selected ? 'border-accent ring-2 ring-accent/45' : 'border-border-subtle'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void selectGlobalWallpaper('local', item.id, { isForceLockActive })
                        }
                        aria-label={`应用本地壁纸 ${item.name}`}
                        className="relative h-full w-full text-left"
                      >
                        {url &&
                          (isVideo ? (
                            <video
                              src={url}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-cover opacity-90"
                            />
                          ) : (
                            <img
                              src={url}
                              alt=""
                              className="h-full w-full object-cover opacity-95"
                            />
                          ))}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                        <div className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                          {isVideo && <Video className="h-2.5 w-2.5" aria-hidden="true" />}
                          <span>{isVideo ? '视频' : '图片'}</span>
                        </div>
                        <div className="absolute bottom-2 left-2 right-14">
                          <div className="truncate text-xs font-bold text-white">{item.name}</div>
                          <div className="text-[10px] text-white/75 tabular-nums">
                            {formatBytes(item.sizeBytes)}
                          </div>
                        </div>
                      </button>

                      <div className="absolute bottom-2 right-2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void toggleWallpaperFavorite(item.favKey)}
                          aria-label={fav ? `取消收藏 ${item.name}` : `收藏 ${item.name}`}
                          className={`flex h-6 w-6 items-center justify-center rounded-full ${
                            fav ? 'bg-amber-400/90 text-slate-950' : 'bg-black/45 text-white/85'
                          }`}
                        >
                          <Star className={`h-3 w-3 ${fav ? 'fill-current' : ''}`} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteMediaBlob(item.id)}
                          aria-label={`删除 ${item.name}`}
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-rose-200 hover:bg-rose-600"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 3. 公共文件夹扫描（兼容 PC Steam Workshop 视频目录） */}
        {showFolderSection && (
          <section className="space-y-2.5 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-txt">公共文件夹 · 兼容 PC Steam 视频目录</h2>
                <p className="text-[11px] text-txt-muted">
                  自动识别普通图片/视频及拷入公共目录的 project.json + 封面 + 视频
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {folderBindings.length > 0 && (
                  <button
                    type="button"
                    disabled={folderLoading}
                    onClick={() => void refreshWallpaperFolders()}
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
                  onClick={() => void pickWallpaperFolder()}
                  className="wb-btn wb-btn-outline h-8 px-3 text-xs"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{folderLoading ? '扫描中…' : '选择文件夹'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-elevated/70 px-3 py-2 text-[11px] leading-relaxed text-txt-secondary">
              说明：Android 11–15 沙盒硬性隔离{' '}
              <code className="rounded bg-card px-1 py-0.5 text-[10px]">/Android/data/io.wallpaperengine.weclient/</code>
              ，第三方应用无法直接读取。请将壁纸视频或电脑端 Steam Workshop 文件夹拷入{' '}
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
                      onClick={() => void removeWallpaperFolder(b.folderId)}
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
                已自动跳过 {skippedScenesTotal} 个专有 3D 场景包（.pkg / .mpkg），如需运行 3D 交互场景请使用下方「系统动态壁纸透传」。
              </div>
            )}

            {folderFiltered.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {folderFiltered.map((item) => {
                  const selected = wp.source === 'folder' && wp.selectedId === item.id;
                  const fav = favSet.has(item.favKey);
                  const badge =
                    item.originTag === 'steam-video'
                      ? 'Steam 视频'
                      : item.mediaKind === 'video'
                        ? '视频'
                        : '图片';
                  return (
                    <div
                      key={item.id}
                      className={`relative h-24 overflow-hidden rounded-2xl border bg-slate-900 transition ${
                        selected ? 'border-accent ring-2 ring-accent/45' : 'border-border-subtle'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void selectGlobalWallpaper('folder', item.id, { isForceLockActive })
                        }
                        aria-label={`应用文件夹壁纸 ${item.title}`}
                        className="relative h-full w-full text-left"
                      >
                        {item.thumbUrl ? (
                          <img
                            src={item.thumbUrl}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-slate-800 text-white/50">
                            <Video className="h-6 w-6" aria-hidden="true" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                        <span className="absolute left-2 top-2 rounded-full bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          {badge}
                        </span>
                        <div className="absolute bottom-2 left-2 right-9 truncate text-xs font-bold text-white">
                          {item.title}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleWallpaperFavorite(item.favKey)}
                        aria-label={fav ? `取消收藏 ${item.title}` : `收藏 ${item.title}`}
                        className={`absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full ${
                          fav ? 'bg-amber-400/90 text-slate-950' : 'bg-black/45 text-white/85'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${fav ? 'fill-current' : ''}`} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border-strong px-4 py-4 text-center text-xs text-txt-muted">
                {systemWallpaperStatus.supported
                  ? folderBindings.length === 0
                    ? '尚未绑定公共壁纸目录。'
                    : '未在已绑定目录中发现匹配的媒体文件。'
                  : '文件夹 SAF 扫描仅在 Android 真机 APK 中可用；当前 Web 预览请使用「本地导入」。'}
              </div>
            )}
          </section>
        )}

        {/* 4. Android 系统动态壁纸透传（Wallpaper Engine 联动） */}
        {showSystemSection && (
          <section className="space-y-3 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-txt">系统动态壁纸透传（Wallpaper Engine 联动）</h2>
                <p className="text-[11px] text-txt-muted">
                  直接透出底层正在运行的 Wallpaper Engine 2D/3D/粒子/交互场景
                </p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  wp.source === 'system-live'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-elevated text-txt-muted'
                }`}
              >
                {wp.source === 'system-live' ? '已开启' : '未开启'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border-subtle bg-elevated/60 p-3 text-xs sm:grid-cols-2">
              <div className="space-y-0.5">
                <div className="text-txt-muted">Wallpaper Engine 客户端</div>
                <div className="font-semibold text-txt">
                  {!systemWallpaperStatus.supported
                    ? 'Web 预览环境（真机可用）'
                    : systemWallpaperStatus.weInstalled
                      ? '已安装'
                      : '未检测到（仍可透传系统动态壁纸）'}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="text-txt-muted">当前系统壁纸</div>
                <div className="truncate font-semibold text-txt">
                  {!systemWallpaperStatus.supported
                    ? '将显示深空微光预览底'
                    : systemWallpaperStatus.isLiveWallpaper
                      ? systemWallpaperStatus.activeLabel || systemWallpaperStatus.activePackage || '动态壁纸运行中'
                      : '静态壁纸或待检测'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isForceLockActive}
                onClick={() =>
                  void selectGlobalWallpaper(
                    wp.source === 'system-live' ? 'none' : 'system-live',
                    wp.source === 'system-live' ? '' : 'system-live',
                    { isForceLockActive },
                  )
                }
                className={`wb-btn h-9 px-3.5 text-xs ${
                  wp.source === 'system-live' ? 'wb-btn-outline' : 'wb-btn-primary'
                }`}
              >
                <span>
                  {isForceLockActive
                    ? '锁机中禁止切换透传'
                    : wp.source === 'system-live'
                      ? '关闭透传并恢复纯色'
                      : '启用系统动态壁纸透传'}
                </span>
              </button>

              {systemWallpaperStatus.supported && (
                <>
                  <button
                    type="button"
                    onClick={() => void openWallpaperEngine()}
                    className="wb-btn wb-btn-outline h-9 px-3 text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>打开 Wallpaper Engine</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openLiveWallpaperChooser()}
                    className="wb-btn wb-btn-ghost h-9 px-3 text-xs"
                  >
                    <span>系统壁纸选择器</span>
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRomHelpOpen((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl bg-elevated/60 px-3 py-2 text-[11px] font-medium text-txt-secondary"
            >
              <span>国产系统（HyperOS / ColorOS / OriginOS / HarmonyOS）后台防暂停指引</span>
              {romHelpOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            {romHelpOpen && (
              <div className="space-y-1 rounded-xl border border-border-subtle bg-elevated/40 px-3 py-2.5 text-[11px] leading-relaxed text-txt-secondary">
                <p>1. 透传切换时仅重启一次应用窗口以切换透明表面格式，日常切换内置/本地/文件夹壁纸无需重启。</p>
                <p>2. 透传与系统桌面共用同一张壁纸；若进入本应用后动态壁纸静止或降帧，请在系统设置中将 Wallpaper Engine 设为「省电无限制 / 允许后台运行」，并在多任务界面加锁。</p>
                <p>3. 建议在 Wallpaper Engine 设置中将帧率控制在 30 FPS 以平衡平板续航与发热。</p>
              </div>
            )}
          </section>
        )}

        {/* 5. 液态玻璃质感调节 */}
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-txt">液态玻璃质感调节</h2>
              <p className="text-[11px] text-txt-muted">
                开启任意壁纸后自动启用，严格跟随当前浅色/深色主题
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void updateWallpaper({
                  backdropDim: DEFAULT_WALLPAPER_SETTINGS.backdropDim,
                  glassBlurPx: DEFAULT_WALLPAPER_SETTINGS.glassBlurPx,
                  glassOpacity: DEFAULT_WALLPAPER_SETTINGS.glassOpacity,
                  reduceBlur: false,
                })
              }
              className="wb-btn wb-btn-ghost h-7 px-2.5 text-[11px]"
            >
              恢复推荐参数
            </button>
          </div>

          <div className="space-y-3 rounded-2xl border border-border-subtle bg-elevated/60 p-3.5 text-xs">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-txt-secondary">背景压暗（提升文字对比度）</span>
                <span className="font-semibold text-accent tabular-nums">
                  {Math.round(wp.backdropDim * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={75}
                step={1}
                value={Math.round(wp.backdropDim * 100)}
                onChange={(e) =>
                  void updateWallpaper({ backdropDim: Number(e.target.value) / 100 })
                }
                className="w-full"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-txt-secondary">玻璃模糊半径</span>
                <span className="font-semibold text-accent tabular-nums">
                  {wp.reduceBlur ? '0 px（已省电关闭）' : `${wp.glassBlurPx} px`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={28}
                step={1}
                disabled={wp.reduceBlur}
                value={wp.glassBlurPx}
                onChange={(e) =>
                  void updateWallpaper({ glassBlurPx: Number(e.target.value) })
                }
                className="w-full disabled:opacity-50"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-txt-secondary">卡片不透明度</span>
                <span className="font-semibold text-accent tabular-nums">
                  {Math.round(wp.glassOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={28}
                max={88}
                step={1}
                value={Math.round(wp.glassOpacity * 100)}
                onChange={(e) =>
                  void updateWallpaper({ glassOpacity: Number(e.target.value) / 100 })
                }
                className="w-full"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border-subtle bg-card/70 px-3 py-2">
              <div>
                <div className="font-semibold text-txt">省电去模糊模式</div>
                <div className="text-[11px] text-txt-muted">关闭高斯模糊，仅保留半透明折射层次</div>
              </div>
              <input
                type="checkbox"
                checked={wp.reduceBlur}
                onChange={(e) => void updateWallpaper({ reduceBlur: e.target.checked })}
                className="h-4 w-4 shrink-0"
              />
            </label>
          </div>
        </section>
      </div>
    </ModalDialog>
  );
}
