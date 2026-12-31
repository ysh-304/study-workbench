import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderOpen,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BUILTIN_THEME_WALLPAPERS,
  DEFAULT_WALLPAPER_SETTINGS,
  WALLPAPER_FILE_ACCEPT,
  describeGlobalWallpaper,
  filterWallpaperItems,
  getOriginBadgeLabel,
  inferWallpaperMediaKind,
} from '../../core/wallpapers';
import { useFocusState } from '../../context/FocusContext';
import {
  useThemeWallpaper,
  useToastActions,
  useTranscodeProgress,
} from '../../context/WorkbenchContext';
import {
  isNativeWallpaperSupported,
  wallpaperBridge,
  type WallpaperCompatProbeResult,
} from '../../native/wallpaperBridge';
import type { TranscodeTargetFormat, WallpaperCatalogTab } from '../../types/models';
import { formatBytes } from '../../utils/dateStats';
import { ModalDialog } from '../../components/common/ModalDialog';
import { WallpaperTileCard } from '../../components/common/WallpaperTileCard';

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
];

const MAX_INLINE_GIF_PREVIEW_BYTES = 4 * 1024 * 1024;

export function WallpaperStudioModal({ open, onClose }: WallpaperStudioModalProps) {
  const {
    settings,
    effectiveTheme,
    nativeWallpapers,
    mediaBlobs,
    mediaUrlMap,
    folderBindings,
    folderWallpapers,
    folderLoading,
    systemWallpaperStatus,
    ensureAllWebMediaLoaded,
    updateWallpaper,
    selectGlobalWallpaper,
    importNativeWallpaper,
    deleteNativeWallpaper,
    transcodeFolderWallpaper,
    cancelTranscode,
    importMediaFile,
    deleteMediaBlob,
    pickWallpaperFolder,
    refreshWallpaperFolders,
    removeWallpaperFolder,
    openWallpaperEngine,
    openLiveWallpaperChooser,
  } = useThemeWallpaper();
  const transcodeProgress = useTranscodeProgress();
  const { pushToast } = useToastActions();
  const { isForceLockActive } = useFocusState();
  const nativeSupported = isNativeWallpaperSupported();

  const [tab, setTab] = useState<WallpaperCatalogTab>('all');
  const [query, setQuery] = useState('');
  const [romHelpOpen, setRomHelpOpen] = useState(false);
  const [modalProbeAlert, setModalProbeAlert] = useState<{
    id: string;
    title: string;
    result: WallpaperCompatProbeResult;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) void ensureAllWebMediaLoaded();
  }, [ensureAllWebMediaLoaded, open]);

  const wp = settings.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS;
  const isGlassActive = wp.source !== 'none';
  const currentLabel = describeGlobalWallpaper(wp, mediaBlobs, folderWallpapers, nativeWallpapers);

  const transcodeActive = Boolean(
    transcodeProgress &&
      transcodeProgress.phase !== 'done' &&
      transcodeProgress.phase !== 'cancelled' &&
      transcodeProgress.phase !== 'error',
  );

  // 弹窗位于 Top-Layer（高于 StudyBackdrop 浮卡），复用去重缓存同步提示不兼容视频
  useEffect(() => {
    if (!open || !nativeSupported || wp.source !== 'folder') {
      setModalProbeAlert(null);
      return;
    }
    const selected = folderWallpapers.find((item) => item.id === wp.selectedId);
    if (!selected || selected.mediaKind !== 'video' || selected.optimized) {
      setModalProbeAlert(null);
      return;
    }
    let alive = true;
    void wallpaperBridge.probeWallpaperCompatCached(selected.id, selected.mediaUrl).then((res) => {
      if (!alive) return;
      if (res.found && !res.compatible) {
        setModalProbeAlert({ id: selected.id, title: selected.title, result: res });
      } else {
        setModalProbeAlert(null);
      }
    });
    return () => {
      alive = false;
    };
  }, [folderWallpapers, nativeSupported, open, wp.selectedId, wp.source]);

  const handleModalRepair = (targetFormat: TranscodeTargetFormat) => {
    if (!modalProbeAlert) return;
    const target = modalProbeAlert;
    setModalProbeAlert(null);
    pushToast(
      targetFormat === 'webm'
        ? `正在独立进程将「${target.title}」转为 WebM (VP8)…`
        : `正在启动独立进程修复「${target.title}」…`,
      'info',
    );
    void transcodeFolderWallpaper(target.id, {
      force: targetFormat === 'webm',
      targetFormat,
    }).then((repaired) => {
      if (repaired) {
        const fmtTag = (repaired.format ?? targetFormat).toUpperCase();
        pushToast(`「${target.title}」已完成 ${fmtTag} 转码修复并刷新`, 'success');
      }
    });
  };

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
        })),
        tab,
        query,
      ),
    [query, tab],
  );

  const nativeFiltered = useMemo(
    () =>
      filterWallpaperItems(
        nativeWallpapers.map((item) => ({
          ...item,
          category: 'local' as const,
        })),
        tab,
        query,
      ),
    [nativeWallpapers, query, tab],
  );

  const localFiltered = useMemo(
    () =>
      filterWallpaperItems(
        localWallpapers.map((item) => ({
          ...item,
          title: item.name,
          category: 'local' as const,
        })),
        tab,
        query,
      ),
    [localWallpapers, query, tab],
  );

  const folderFiltered = useMemo(
    () =>
      filterWallpaperItems(
        folderWallpapers.map((item) => ({
          ...item,
          category: 'folder' as const,
        })),
        tab,
        query,
      ),
    [folderWallpapers, query, tab],
  );

  const skippedScenesTotal = useMemo(
    () => folderBindings.reduce((sum, b) => sum + b.skippedSceneCount, 0),
    [folderBindings],
  );

  const handleImportButton = async () => {
    if (nativeSupported) {
      const item = await importNativeWallpaper();
      if (item) {
        await selectGlobalWallpaper('local', item.id, { isForceLockActive });
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleImportLocal = async (file?: File) => {
    if (!file) return;
    const record = await importMediaFile(file, inferWallpaperMediaKind(file.name, file.type));
    if (record) {
      await selectGlobalWallpaper('local', record.id, { isForceLockActive });
    }
  };

  const showBuiltinSection = tab === 'all' || tab === 'builtin';
  const showLocalSection = tab === 'all' || tab === 'local';
  const showFolderSection = tab === 'all' || tab === 'folder';
  const showSystemSection = tab === 'all' || tab === 'system';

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

        {/* 内联前置快检不兼容提示（因原生 <dialog> 层级高于背景浮卡） */}
        {!transcodeActive && modalProbeAlert && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-bold text-txt">
                  「{modalProbeAlert.title}」需转码优化（快检 {modalProbeAlert.result.elapsedMs}ms）
                </div>
                <div className="text-[11px] leading-relaxed text-txt-secondary">
                  {modalProbeAlert.result.reason}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => handleModalRepair('mp4')}
                className="wb-btn wb-btn-primary h-7 px-3 text-[11px]"
              >
                转码修复
              </button>
              <button
                type="button"
                onClick={() => handleModalRepair('webm')}
                className="wb-btn wb-btn-outline h-7 px-3 text-[11px]"
              >
                转为 WebM
              </button>
            </div>
          </div>
        )}

        {/* 内联转码进度条（Android FFmpeg 自动探测/转码时可见并可随时取消） */}
        {transcodeActive && transcodeProgress && (
          <div className="flex items-center gap-3 rounded-2xl border border-accent/35 bg-accent-soft/60 px-3.5 py-2.5 text-xs">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-txt">{transcodeProgress.message}</span>
                <span className="shrink-0 font-bold text-accent tabular-nums">
                  {transcodeProgress.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-card/80">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${Math.min(100, Math.max(4, transcodeProgress.percent))}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => void cancelTranscode()}
              className="wb-btn wb-btn-outline h-7 shrink-0 px-2.5 text-[11px] text-rose-600 dark:text-rose-400"
            >
              取消
            </button>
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
              {builtinFiltered.map((item) => (
                <WallpaperTileCard
                  key={item.id}
                  title={item.name}
                  badge={item.tag}
                  tone={item.tone}
                  previewCss={item.previewCss}
                  selected={wp.source === 'builtin' && wp.selectedId === item.id}
                  ariaLabel={`应用内置壁纸 ${item.name}`}
                  onSelect={() =>
                    void selectGlobalWallpaper('builtin', item.id, { isForceLockActive })
                  }
                />
              ))}
            </div>
          </section>
        )}

        {/* 2. 本地图片 / 动态视频 / .mpkg */}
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
                onClick={() => void handleImportButton()}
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
                  void handleImportLocal(e.target.files?.[0]);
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
                      selected={wp.source === 'local' && wp.selectedId === item.id}
                      ariaLabel={`应用本地壁纸 ${item.title}`}
                      deleteLabel={`删除 ${item.title}`}
                      onSelect={() =>
                        void selectGlobalWallpaper('local', item.id, { isForceLockActive })
                      }
                      onDelete={() => void deleteNativeWallpaper(item.id)}
                    />
                  );
                })}
                {localFiltered.map((item) => {
                  const isVideo = item.kind === 'wallpaper-video';
                  const blobUrl = mediaUrlMap.get(item.id) ?? null;
                  const badge = getOriginBadgeLabel(
                    item.originTag,
                    isVideo ? 'video' : 'image',
                  );
                  return (
                    <WallpaperTileCard
                      key={item.id}
                      title={item.name}
                      subtitle={formatBytes(item.sizeBytes)}
                      badge={badge}
                      isVideo={isVideo}
                      imageUrl={item.thumbDataUrl ?? (!isVideo ? blobUrl : null)}
                      videoUrl={isVideo && !item.thumbDataUrl ? blobUrl : null}
                      selected={wp.source === 'local' && wp.selectedId === item.id}
                      ariaLabel={`应用本地壁纸 ${item.name}`}
                      deleteLabel={`删除 ${item.name}`}
                      onSelect={() =>
                        void selectGlobalWallpaper('local', item.id, { isForceLockActive })
                      }
                      onDelete={() => void deleteMediaBlob(item.id)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 3. 公共文件夹扫描（兼容 .mpkg / PC Steam / 全常见动图视频） */}
        {showFolderSection && (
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
                已跳过 {skippedScenesTotal} 个无可用视频/图片的纯 3D 着色器场景包，此类场景请使用下方「系统动态壁纸透传」。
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
                      selected={wp.source === 'folder' && wp.selectedId === item.id}
                      ariaLabel={`应用文件夹壁纸 ${item.title}`}
                      onSelect={() =>
                        void selectGlobalWallpaper('folder', item.id, { isForceLockActive })
                      }
                    />
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border-strong px-4 py-4 text-center text-xs text-txt-muted">
                {systemWallpaperStatus.supported
                  ? folderBindings.length === 0
                    ? '尚未绑定公共壁纸目录。'
                    : '未在已绑定目录中发现匹配的媒体文件或可解析的 .mpkg 包。'
                  : '文件夹 SAF 扫描仅在 Android 真机 APK 中可用；当前 Web 预览请使用上方「本地导入」（同样支持 .mpkg / GIF / 视频）。'}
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
