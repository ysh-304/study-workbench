import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Sparkles, X } from 'lucide-react';
import {
  BUILTIN_THEME_WALLPAPERS,
  DEFAULT_WALLPAPER_SETTINGS,
  describeGlobalWallpaper,
  filterWallpaperItems,
  inferWallpaperMediaKind,
} from '../../core/wallpapers';
import { useFocusState } from '../../context/FocusContext';
import {
  useThemeSettings,
  useToastActions,
  useTranscodeProgress,
  useWallpaperLibrary,
} from '../../context/WorkbenchContext';
import {
  isNativeWallpaperSupported,
  wallpaperBridge,
  type WallpaperCompatProbeResult,
} from '../../native/wallpaperBridge';
import type { TranscodeTargetFormat, WallpaperCatalogTab } from '../../types/models';
import { ModalDialog } from '../../components/common/ModalDialog';
import { FolderBindingSection } from './wallpaper/FolderBindingSection';
import { LiquidGlassControls } from './wallpaper/LiquidGlassControls';
import { SystemLiveWallpaperSection } from './wallpaper/SystemLiveWallpaperSection';
import { WallpaperCatalogGrid } from './wallpaper/WallpaperCatalogGrid';
import { WallpaperStudioBanners } from './wallpaper/WallpaperStudioBanners';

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

export function WallpaperStudioModal({ open, onClose }: WallpaperStudioModalProps) {
  const { settings, effectiveTheme, updateWallpaper } = useThemeSettings();
  const {
    nativeWallpapers,
    mediaBlobs,
    mediaUrlMap,
    folderBindings,
    folderWallpapers,
    folderLoading,
    systemWallpaperStatus,
    ensureAllWebMediaLoaded,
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
  } = useWallpaperLibrary();
  const transcodeProgress = useTranscodeProgress();
  const { pushToast } = useToastActions();
  const { isForceLockActive } = useFocusState();
  const nativeSupported = isNativeWallpaperSupported();

  const [tab, setTab] = useState<WallpaperCatalogTab>('all');
  const [query, setQuery] = useState('');
  const [modalProbeAlert, setModalProbeAlert] = useState<{
    id: string;
    title: string;
    result: WallpaperCompatProbeResult;
  } | null>(null);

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
      mediaBlobs.filter((m) => m.kind === 'wallpaper-image' || m.kind === 'wallpaper-video'),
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
        nativeWallpapers.map((item) => ({ ...item, category: 'local' as const })),
        tab,
        query,
      ),
    [nativeWallpapers, query, tab],
  );
  const localFiltered = useMemo(
    () =>
      filterWallpaperItems(
        localWallpapers.map((item) => ({ ...item, title: item.name, category: 'local' as const })),
        tab,
        query,
      ),
    [localWallpapers, query, tab],
  );
  const folderFiltered = useMemo(
    () =>
      filterWallpaperItems(
        folderWallpapers.map((item) => ({ ...item, category: 'folder' as const })),
        tab,
        query,
      ),
    [folderWallpapers, query, tab],
  );
  const skippedScenesTotal = useMemo(
    () => folderBindings.reduce((sum, b) => sum + b.skippedSceneCount, 0),
    [folderBindings],
  );

  const handleImportNative = async () => {
    const item = await importNativeWallpaper();
    if (item) {
      await selectGlobalWallpaper('local', item.id, { isForceLockActive });
    }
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
    <ModalDialog open={open} onClose={onClose} title="全局壁纸与液态玻璃" maxWidthClass="max-w-2xl">
      <div className="space-y-5">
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

        <WallpaperStudioBanners
          transcodeActive={transcodeActive}
          transcodeProgress={transcodeProgress}
          modalProbeAlert={modalProbeAlert}
          onRepair={handleModalRepair}
          onCancelTranscode={() => void cancelTranscode()}
        />

        <WallpaperCatalogGrid
          showBuiltinSection={showBuiltinSection}
          showLocalSection={showLocalSection}
          builtinFiltered={builtinFiltered}
          nativeFiltered={nativeFiltered}
          localFiltered={localFiltered}
          mediaUrlMap={mediaUrlMap}
          selectedSource={wp.source}
          selectedId={wp.selectedId}
          query={query}
          nativeSupported={nativeSupported}
          transcodeActive={transcodeActive}
          onSelect={(source, id) => void selectGlobalWallpaper(source, id, { isForceLockActive })}
          onImportNative={() => void handleImportNative()}
          onImportLocalFile={(file) => void handleImportLocal(file)}
          onDeleteNative={(id) => void deleteNativeWallpaper(id)}
          onDeleteLocalBlob={(id) => void deleteMediaBlob(id)}
        />

        {showFolderSection && (
          <FolderBindingSection
            folderBindings={folderBindings}
            folderFiltered={folderFiltered}
            folderLoading={folderLoading}
            systemSupported={systemWallpaperStatus.supported}
            skippedScenesTotal={skippedScenesTotal}
            selectedSource={wp.source}
            selectedId={wp.selectedId}
            onRefresh={() => void refreshWallpaperFolders()}
            onPickFolder={() => void pickWallpaperFolder()}
            onRemoveFolder={(id) => void removeWallpaperFolder(id)}
            onSelect={(source, id) => void selectGlobalWallpaper(source, id, { isForceLockActive })}
          />
        )}

        {showSystemSection && (
          <SystemLiveWallpaperSection
            selectedSource={wp.source}
            systemWallpaperStatus={systemWallpaperStatus}
            isForceLockActive={isForceLockActive}
            onTogglePassthrough={() =>
              void selectGlobalWallpaper(
                wp.source === 'system-live' ? 'none' : 'system-live',
                wp.source === 'system-live' ? '' : 'system-live',
                { isForceLockActive },
              )
            }
            onOpenWallpaperEngine={() => void openWallpaperEngine()}
            onOpenLiveWallpaperChooser={() => void openLiveWallpaperChooser()}
          />
        )}

        <LiquidGlassControls
          wallpaper={wp}
          onUpdate={(patch) => void updateWallpaper(patch)}
        />
      </div>
    </ModalDialog>
  );
}
