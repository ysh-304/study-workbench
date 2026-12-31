import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { resolveEffectiveTheme } from '../core/themes';
import {
  DEFAULT_WALLPAPER_SETTINGS,
  FOLLOW_GLOBAL_SCENE_ID,
  normalizeWallpaperSettings,
} from '../core/wallpapers';
import { isNativePlatform } from '../native/platform';
import { isNativeWallpaperSupported, wallpaperBridge } from '../native/wallpaperBridge';
import type {
  AppSettings,
  FolderWallpaperItem,
  GlobalWallpaperSource,
  NativeWallpaperItem,
  SystemWallpaperStatus,
  TranscodeTargetFormat,
  WallpaperFolderBinding,
} from '../types/models';
import type { ToastMessage } from './UiNavContext';

interface UseNativeWallpaperOpsOptions {
  getLatestSettings: () => AppSettings;
  commitSettings: (next: AppSettings) => Promise<void>;
  mutateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  setNativeWallpapers: Dispatch<SetStateAction<NativeWallpaperItem[]>>;
  setNativeStorageBytes: Dispatch<SetStateAction<number>>;
  setFolderBindings: Dispatch<SetStateAction<WallpaperFolderBinding[]>>;
  setFolderWallpapers: Dispatch<SetStateAction<FolderWallpaperItem[]>>;
  setFolderLoading: Dispatch<SetStateAction<boolean>>;
  setSystemWallpaperStatus: Dispatch<SetStateAction<SystemWallpaperStatus>>;
}

/**
 * 原生壁纸仓库、SAF 公共目录与转码控制动作 Hook，
 * 配合 WallpaperLibraryContext 保持状态容器简洁内聚。
 */
export function useNativeWallpaperOps({
  getLatestSettings,
  commitSettings,
  mutateSettings,
  pushToast,
  setNativeWallpapers,
  setNativeStorageBytes,
  setFolderBindings,
  setFolderWallpapers,
  setFolderLoading,
  setSystemWallpaperStatus,
}: UseNativeWallpaperOpsOptions) {
  const selectGlobalWallpaper = useCallback(
    async (
      source: GlobalWallpaperSource,
      selectedId: string,
      options?: { isForceLockActive?: boolean },
    ) => {
      const prev = getLatestSettings();
      const currentSource = prev.wallpaper?.source ?? 'none';
      const touchesPassthrough = currentSource === 'system-live' || source === 'system-live';
      if (touchesPassthrough && options?.isForceLockActive) {
        pushToast('强制锁机专注期间禁止切换系统动态壁纸透传', 'error');
        return;
      }

      const next: AppSettings = {
        ...prev,
        wallpaper: normalizeWallpaperSettings({
          ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
          source,
          selectedId,
        }),
        updatedAt: Date.now(),
      };
      // 触发 Android Activity recreate() 切换透传前必须确保设置已写入 IndexedDB
      await commitSettings(next);

      if (isNativePlatform() && touchesPassthrough) {
        const isDark = resolveEffectiveTheme(next.theme) === 'dark';
        const targetEnabled = source === 'system-live';
        try {
          const res = await wallpaperBridge.setSystemWallpaperPassthrough(targetEnabled, isDark);
          if (res.changed) {
            pushToast(targetEnabled ? '正在开启系统动态壁纸透传…' : '正在恢复纯色窗口…', 'info');
          } else {
            setSystemWallpaperStatus((s) => ({ ...s, passthroughActive: res.applied }));
          }
        } catch {
          pushToast('切换系统动态壁纸透传失败', 'error');
        }
      } else if (source === 'system-live') {
        pushToast('当前为 Web 预览环境，已启用液态玻璃模拟底；Android 真机将透传系统动态壁纸', 'info');
      }
    },
    [commitSettings, getLatestSettings, pushToast, setSystemWallpaperStatus],
  );

  const importNativeWallpaper = useCallback(async (): Promise<NativeWallpaperItem | null> => {
    if (!isNativeWallpaperSupported()) return null;
    try {
      const res = await wallpaperBridge.importNativeWallpaper();
      if (res.cancelled || !res.item) return null;
      if (Array.isArray(res.items)) setNativeWallpapers(res.items);
      if (typeof res.storageBytes === 'number') setNativeStorageBytes(res.storageBytes);
      const tag =
        res.item.originTag === 'mpkg-video'
          ? 'MPKG 视频'
          : res.item.mediaKind === 'video'
            ? '视频'
            : '壁纸';
      pushToast(`已导入优化${tag}「${res.item.title}」`, 'success');
      return res.item;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入壁纸失败';
      if (msg === 'CANCELLED' || msg.includes('取消')) return null;
      pushToast(msg, 'error');
      return null;
    }
  }, [pushToast, setNativeStorageBytes, setNativeWallpapers]);

  const deleteNativeWallpaper = useCallback(
    async (id: string) => {
      try {
        const res = await wallpaperBridge.deleteNativeWallpaper(id);
        setNativeWallpapers(res.items);
        setNativeStorageBytes(res.storageBytes);
        mutateSettings((prev) => {
          const fsPatch: Partial<AppSettings['focusScreen']> = {};
          if (prev.focusScreen.sceneId === id) fsPatch.sceneId = FOLLOW_GLOBAL_SCENE_ID;
          const wpReset = prev.wallpaper?.source === 'local' && prev.wallpaper.selectedId === id;
          if (Object.keys(fsPatch).length === 0 && !wpReset) return prev;
          return {
            ...prev,
            focusScreen: { ...prev.focusScreen, ...fsPatch },
            wallpaper: wpReset
              ? { ...prev.wallpaper, source: 'none', selectedId: '' }
              : prev.wallpaper,
            updatedAt: Date.now(),
          };
        });
        pushToast('已删除壁纸并释放私有存储空间', 'info');
      } catch {
        pushToast('删除原生壁纸失败', 'error');
      }
    },
    [mutateSettings, pushToast, setNativeStorageBytes, setNativeWallpapers],
  );

  const transcodeFolderWallpaper = useCallback(
    async (id: string, options?: { force?: boolean; targetFormat?: TranscodeTargetFormat }) => {
      if (!isNativeWallpaperSupported()) return null;
      try {
        const res = await wallpaperBridge.transcodeFolderWallpaper(id, options);
        wallpaperBridge.clearWallpaperProbeCache(id);
        setFolderWallpapers((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  mediaUrl: res.mediaUrl,
                  thumbUrl: res.thumbUrl ?? item.thumbUrl,
                  optimized: true,
                }
              : item,
          ),
        );
        setNativeStorageBytes(res.storageBytes);
        return {
          mediaUrl: res.mediaUrl,
          thumbUrl: res.thumbUrl,
          cached: res.cached,
          format: res.format,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '转码修复失败';
        if (msg !== 'CANCELLED' && !msg.includes('取消')) pushToast(msg, 'error');
        return null;
      }
    },
    [pushToast, setFolderWallpapers, setNativeStorageBytes],
  );

  const retranscodeNativeWallpaper = useCallback(
    async (
      id: string,
      options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
    ): Promise<NativeWallpaperItem | null> => {
      if (!isNativeWallpaperSupported()) return null;
      try {
        const res = await wallpaperBridge.retranscodeNativeWallpaper(id, options);
        setNativeWallpapers(res.items.map((item) => (item.id === res.item.id ? res.item : item)));
        setNativeStorageBytes(res.storageBytes);
        return res.item;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '强制重转失败';
        if (msg !== 'CANCELLED' && !msg.includes('取消')) pushToast(msg, 'error');
        return null;
      }
    },
    [pushToast, setNativeStorageBytes, setNativeWallpapers],
  );

  const cancelTranscode = useCallback(async () => {
    await wallpaperBridge.cancelTranscode();
    pushToast('已取消视频转码', 'info');
  }, [pushToast]);

  const refreshNativeStorageStats = useCallback(async () => {
    const stats = await wallpaperBridge.getWallpaperStorageStats();
    setNativeStorageBytes(stats.bytes);
    return stats;
  }, [setNativeStorageBytes]);

  const pickWallpaperFolder = useCallback(async () => {
    setFolderLoading(true);
    try {
      const res = await wallpaperBridge.pickWallpaperFolder();
      if (res.cancelled) return;
      wallpaperBridge.clearWallpaperProbeCache();
      setFolderBindings(res.bindings);
      setFolderWallpapers(res.items);
      const added = res.bindings.find((b) => b.folderId === res.addedFolderId);
      if (added) {
        const sceneHint =
          added.skippedSceneCount > 0 ? `（已跳过 ${added.skippedSceneCount} 个 3D 场景包）` : '';
        pushToast(
          `已扫描「${added.displayName}」，共识别 ${added.itemCount} 项媒体${sceneHint}`,
          'success',
        );
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '选择文件夹失败', 'error');
    } finally {
      setFolderLoading(false);
    }
  }, [pushToast, setFolderBindings, setFolderLoading, setFolderWallpapers]);

  const refreshWallpaperFolders = useCallback(async () => {
    setFolderLoading(true);
    try {
      const res = await wallpaperBridge.refreshWallpaperFolders();
      wallpaperBridge.clearWallpaperProbeCache();
      setFolderBindings(res.bindings);
      setFolderWallpapers(res.items);
      pushToast(`已刷新壁纸目录，共 ${res.items.length} 项媒体`, 'success');
    } catch {
      pushToast('刷新壁纸目录失败', 'error');
    } finally {
      setFolderLoading(false);
    }
  }, [pushToast, setFolderBindings, setFolderLoading, setFolderWallpapers]);

  const removeWallpaperFolder = useCallback(
    async (folderId: string) => {
      setFolderLoading(true);
      try {
        const res = await wallpaperBridge.removeWallpaperFolder(folderId);
        setFolderBindings(res.bindings);
        setFolderWallpapers(res.items);
        const current = getLatestSettings();
        if (
          current.wallpaper?.source === 'folder' &&
          !res.items.some((item) => item.id === current.wallpaper.selectedId)
        ) {
          await commitSettings({
            ...current,
            wallpaper: { ...current.wallpaper, source: 'none', selectedId: '' },
            updatedAt: Date.now(),
          });
        }
        pushToast('已移除壁纸目录绑定', 'info');
      } catch {
        pushToast('移除目录失败', 'error');
      } finally {
        setFolderLoading(false);
      }
    },
    [commitSettings, getLatestSettings, pushToast, setFolderBindings, setFolderLoading, setFolderWallpapers],
  );

  const openWallpaperEngine = useCallback(async () => {
    try {
      const res = await wallpaperBridge.openWallpaperEngine();
      if (res.opened === 'system-chooser') {
        pushToast('未检测到 Wallpaper Engine，已打开系统动态壁纸选择器', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法打开 Wallpaper Engine', 'error');
    }
  }, [pushToast]);

  const openLiveWallpaperChooser = useCallback(async () => {
    try {
      await wallpaperBridge.openLiveWallpaperChooser();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法打开系统动态壁纸选择器', 'error');
    }
  }, [pushToast]);

  return {
    selectGlobalWallpaper,
    importNativeWallpaper,
    deleteNativeWallpaper,
    transcodeFolderWallpaper,
    retranscodeNativeWallpaper,
    cancelTranscode,
    refreshNativeStorageStats,
    pickWallpaperFolder,
    refreshWallpaperFolders,
    removeWallpaperFolder,
    openWallpaperEngine,
    openLiveWallpaperChooser,
  };
}
