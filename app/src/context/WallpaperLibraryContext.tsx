import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { resolveEffectiveTheme } from '../core/themes';
import { buildImportedMediaRecord } from '../core/wallpaperMediaImport';
import { applyTranscodeCrashRecovery, FOLLOW_GLOBAL_SCENE_ID } from '../core/wallpapers';
import { dbDeleteMediaBlob, dbGetAllMediaBlobs, dbSaveMediaBlob } from '../db/database';
import { addAppActiveListener, isNativePlatform } from '../native/platform';
import { DEFAULT_SYSTEM_WALLPAPER_STATUS, wallpaperBridge } from '../native/wallpaperBridge';
import type {
  AppSettings,
  FolderWallpaperItem,
  MediaBlobKind,
  MediaBlobRecord,
  NativeWallpaperItem,
  SystemWallpaperStatus,
  TranscodeProgressEvent,
  WallpaperFolderBinding,
} from '../types/models';
import { useThemeSettings } from './ThemeSettingsContext';
import { useToastActions } from './UiNavContext';
import { useNativeWallpaperOps } from './useNativeWallpaperOps';

type NativeWallpaperOps = ReturnType<typeof useNativeWallpaperOps>;

export interface WallpaperLibraryContextValue extends NativeWallpaperOps {
  nativeWallpapers: NativeWallpaperItem[];
  nativeStorageBytes: number;
  folderBindings: WallpaperFolderBinding[];
  folderWallpapers: FolderWallpaperItem[];
  folderLoading: boolean;
  systemWallpaperStatus: SystemWallpaperStatus;
  mediaBlobs: MediaBlobRecord[];
  mediaUrlMap: Map<string, string>;
  allWebMediaLoaded: boolean;
  ensureAllWebMediaLoaded: () => Promise<void>;
  hydrateWebMediaBlobs: (initialBlobs: MediaBlobRecord[]) => void;
  importMediaFile: (file: File, kind: MediaBlobKind) => Promise<MediaBlobRecord | null>;
  deleteMediaBlob: (id: string) => Promise<void>;
  syncPassthroughAfterRestore: (nextSettings: AppSettings) => void;
}

const WallpaperLibraryContext = createContext<WallpaperLibraryContextValue | null>(null);
const TranscodeProgressContext = createContext<TranscodeProgressEvent | null>(null);

/**
 * 壁纸资产与媒体运行时 Context（嵌套在 ThemeSettingsProvider 内）：
 * 管理原生仓库、SAF 文件夹、系统透传状态、Web IndexedDB 媒体 Blob，
 * 以及独立订阅的 TranscodeProgressContext（防止进度 tick 触发 `<video>` 重渲染）。
 */
export function WallpaperLibraryProvider({
  ready,
  children,
}: {
  ready: boolean;
  children: ReactNode;
}) {
  const { pushToast } = useToastActions();
  const { getLatestSettings, commitSettings, mutateSettings, setPassthroughActive } =
    useThemeSettings();

  const [mediaBlobs, setMediaBlobs] = useState<MediaBlobRecord[]>([]);
  const [allWebMediaLoaded, setAllWebMediaLoaded] = useState(false);
  const [nativeWallpapers, setNativeWallpapers] = useState<NativeWallpaperItem[]>([]);
  const [nativeStorageBytes, setNativeStorageBytes] = useState(0);
  const [folderBindings, setFolderBindings] = useState<WallpaperFolderBinding[]>([]);
  const [folderWallpapers, setFolderWallpapers] = useState<FolderWallpaperItem[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);
  const [systemWallpaperStatus, setSystemWallpaperStatus] = useState<SystemWallpaperStatus>(
    DEFAULT_SYSTEM_WALLPAPER_STATUS,
  );
  const [transcodeProgress, setTranscodeProgress] = useState<TranscodeProgressEvent | null>(null);

  const urlRegistryRef = useRef<Map<string, string>>(new Map());
  const passthroughRef = useRef(false);
  passthroughRef.current = systemWallpaperStatus.passthroughActive;
  const webMediaPromiseRef = useRef<Promise<void> | null>(null);
  const progressClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPassthroughActive(systemWallpaperStatus.passthroughActive);
  }, [setPassthroughActive, systemWallpaperStatus.passthroughActive]);

  const hydrateWebMediaBlobs = useCallback((initialBlobs: MediaBlobRecord[]) => {
    setMediaBlobs(initialBlobs);
    setAllWebMediaLoaded(false);
  }, []);

  const ensureAllWebMediaLoaded = useCallback(async () => {
    if (allWebMediaLoaded) return;
    if (webMediaPromiseRef.current) return webMediaPromiseRef.current;
    const p = dbGetAllMediaBlobs()
      .then((rows) => {
        setMediaBlobs(rows);
        setAllWebMediaLoaded(true);
      })
      .catch(() => {})
      .finally(() => {
        webMediaPromiseRef.current = null;
      });
    webMediaPromiseRef.current = p;
    return p;
  }, [allWebMediaLoaded]);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const syncNative = async () => {
      const [status, scanned, nativeRes, recovery] = await Promise.all([
        wallpaperBridge.getSystemWallpaperStatus(),
        wallpaperBridge.listFolderWallpapers(),
        wallpaperBridge.listNativeWallpapers(),
        wallpaperBridge.consumeTranscodeRecovery(),
        wallpaperBridge.initMediaRangeSelfTest(),
      ]);
      if (!alive) return;
      setSystemWallpaperStatus(status);
      setFolderBindings(scanned.bindings);
      setFolderWallpapers(scanned.items);
      setNativeWallpapers(nativeRes.items);
      setNativeStorageBytes(nativeRes.storageBytes);

      if (recovery.recovered && recovery.crashedId) {
        const applied = applyTranscodeCrashRecovery(getLatestSettings(), recovery.crashedId);
        if (applied.changed) void commitSettings(applied.nextSettings);
        const label = recovery.title || recovery.crashedId;
        pushToast(
          `检测到上次「${label}」转码引发异常崩溃，已自动熔断并恢复纯色背景（学习数据完整保留）`,
          'error',
        );
      }
    };
    void syncNative();

    const removeProgress = wallpaperBridge.addTranscodeProgressListener((ev) => {
      if (!alive) return;
      if (progressClearTimerRef.current) {
        window.clearTimeout(progressClearTimerRef.current);
        progressClearTimerRef.current = null;
      }
      setTranscodeProgress(ev);
      if (ev.phase === 'done' || ev.phase === 'cancelled' || ev.phase === 'error') {
        const delay = ev.phase === 'error' ? 3200 : 1400;
        progressClearTimerRef.current = window.setTimeout(() => {
          progressClearTimerRef.current = null;
          setTranscodeProgress(null);
        }, delay);
      }
    });

    const removeActive = addAppActiveListener((isActive) => {
      if (!isActive) return;
      void wallpaperBridge.getSystemWallpaperStatus().then((status) => {
        if (alive) setSystemWallpaperStatus(status);
      });
    });

    return () => {
      alive = false;
      removeProgress();
      removeActive();
      if (progressClearTimerRef.current) {
        window.clearTimeout(progressClearTimerRef.current);
        progressClearTimerRef.current = null;
      }
    };
  }, [commitSettings, getLatestSettings, pushToast, ready]);

  const mediaUrlMap = useMemo(() => {
    const registry = urlRegistryRef.current;
    const activeIds = new Set(mediaBlobs.map((item) => item.id));
    for (const [id, url] of registry.entries()) {
      if (!activeIds.has(id)) {
        URL.revokeObjectURL(url);
        registry.delete(id);
      }
    }
    const nextMap = new Map<string, string>();
    for (const item of mediaBlobs) {
      let url = registry.get(item.id);
      if (!url) {
        url = URL.createObjectURL(item.blob);
        registry.set(item.id, url);
      }
      nextMap.set(item.id, url);
    }
    return nextMap;
  }, [mediaBlobs]);

  useEffect(() => {
    return () => {
      for (const url of urlRegistryRef.current.values()) URL.revokeObjectURL(url);
      urlRegistryRef.current.clear();
    };
  }, []);

  const nativeOps = useNativeWallpaperOps({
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
  });

  const importMediaFile = useCallback(
    async (file: File, kind: MediaBlobKind): Promise<MediaBlobRecord | null> => {
      const result = await buildImportedMediaRecord(file, kind);
      if (!result.ok) {
        pushToast(result.message, 'error');
        return null;
      }
      await dbSaveMediaBlob(result.record);
      setMediaBlobs((prev) => [result.record, ...prev]);
      pushToast(
        result.fromMpkg
          ? `已从 MPKG 解析导入「${result.record.name}」`
          : `已导入「${result.record.name}」`,
        'success',
      );
      return result.record;
    },
    [pushToast],
  );

  const deleteMediaBlob = useCallback(
    async (id: string) => {
      await dbDeleteMediaBlob(id);
      setMediaBlobs((prev) => prev.filter((item) => item.id !== id));
      mutateSettings((prev) => {
        const fsPatch: Partial<AppSettings['focusScreen']> = {};
        if (prev.focusScreen.sceneId === id) fsPatch.sceneId = FOLLOW_GLOBAL_SCENE_ID;
        if (prev.focusScreen.ambientSound === id) fsPatch.ambientSound = 'none';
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
    },
    [mutateSettings],
  );

  const syncPassthroughAfterRestore = useCallback((nextSettings: AppSettings) => {
    if (
      isNativePlatform() &&
      passthroughRef.current &&
      nextSettings.wallpaper.source !== 'system-live'
    ) {
      void wallpaperBridge.setSystemWallpaperPassthrough(
        false,
        resolveEffectiveTheme(nextSettings.theme) === 'dark',
      );
    }
  }, []);

  const value = useMemo<WallpaperLibraryContextValue>(
    () => ({
      nativeWallpapers,
      nativeStorageBytes,
      folderBindings,
      folderWallpapers,
      folderLoading,
      systemWallpaperStatus,
      mediaBlobs,
      mediaUrlMap,
      allWebMediaLoaded,
      ensureAllWebMediaLoaded,
      hydrateWebMediaBlobs,
      importMediaFile,
      deleteMediaBlob,
      syncPassthroughAfterRestore,
      ...nativeOps,
    }),
    [
      allWebMediaLoaded,
      deleteMediaBlob,
      ensureAllWebMediaLoaded,
      folderBindings,
      folderLoading,
      folderWallpapers,
      hydrateWebMediaBlobs,
      importMediaFile,
      mediaBlobs,
      mediaUrlMap,
      nativeOps,
      nativeStorageBytes,
      nativeWallpapers,
      syncPassthroughAfterRestore,
      systemWallpaperStatus,
    ],
  );

  return (
    <TranscodeProgressContext.Provider value={transcodeProgress}>
      <WallpaperLibraryContext.Provider value={value}>{children}</WallpaperLibraryContext.Provider>
    </TranscodeProgressContext.Provider>
  );
}

export function useWallpaperLibrary(): WallpaperLibraryContextValue {
  const ctx = useContext(WallpaperLibraryContext);
  if (!ctx) throw new Error('useWallpaperLibrary 必须在 WallpaperLibraryProvider 内使用');
  return ctx;
}

export function useTranscodeProgress(): TranscodeProgressEvent | null {
  return useContext(TranscodeProgressContext);
}
