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
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { applyThemeToDom, resolveEffectiveTheme } from '../core/themes';
import {
  DEFAULT_WALLPAPER_SETTINGS,
  applyTranscodeCrashRecovery,
  guessMimeType,
  inferWallpaperMediaKind,
  isGifMedia,
  isMpkgFile,
  normalizeWallpaperSettings,
} from '../core/wallpapers';
import { parseMpkgFile } from '../core/mpkgParser';
import {
  dbDeleteMediaBlob,
  dbGetAllMediaBlobs,
  dbSaveMediaBlob,
  dbSaveSettings,
} from '../db/database';
import { createDefaultSettings } from '../db/defaults';
import {
  DEFAULT_SYSTEM_WALLPAPER_STATUS,
  isNativeWallpaperSupported,
  wallpaperBridge,
} from '../native/wallpaperBridge';
import type {
  AppSettings,
  FolderWallpaperItem,
  GlobalWallpaperSettings,
  GlobalWallpaperSource,
  MediaBlobKind,
  MediaBlobRecord,
  NativeWallpaperItem,
  SystemWallpaperStatus,
  TranscodeProgressEvent,
  TranscodeTargetFormat,
  WallpaperFolderBinding,
} from '../types/models';
import { useToastActions } from './UiNavContext';

interface ThemeWallpaperContextValue {
  settings: AppSettings;
  effectiveTheme: 'light' | 'dark';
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
  hydrateThemeState: (settings: AppSettings, initialBlobs: MediaBlobRecord[]) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  updateFocusScreen: (patch: Partial<AppSettings['focusScreen']>) => Promise<void>;
  updateWallpaper: (patch: Partial<GlobalWallpaperSettings>) => Promise<void>;
  selectGlobalWallpaper: (
    source: GlobalWallpaperSource,
    selectedId: string,
    options?: { isForceLockActive?: boolean },
  ) => Promise<void>;
  importNativeWallpaper: () => Promise<NativeWallpaperItem | null>;
  deleteNativeWallpaper: (id: string) => Promise<void>;
  transcodeFolderWallpaper: (
    id: string,
    options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
  ) => Promise<{
    mediaUrl: string;
    thumbUrl?: string;
    cached: boolean;
    format?: TranscodeTargetFormat;
  } | null>;
  retranscodeNativeWallpaper: (
    id: string,
    options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
  ) => Promise<NativeWallpaperItem | null>;
  cancelTranscode: () => Promise<void>;
  refreshNativeStorageStats: () => Promise<{ bytes: number; nativeCount: number; cacheCount: number }>;
  pickWallpaperFolder: () => Promise<void>;
  refreshWallpaperFolders: () => Promise<void>;
  removeWallpaperFolder: (folderId: string) => Promise<void>;
  openWallpaperEngine: () => Promise<void>;
  openLiveWallpaperChooser: () => Promise<void>;
  importMediaFile: (file: File, kind: MediaBlobKind) => Promise<MediaBlobRecord | null>;
  deleteMediaBlob: (id: string) => Promise<void>;
  syncPassthroughAfterRestore: (nextSettings: AppSettings) => void;
  ensureFocusModuleEnabled: () => void;
}

const ThemeWallpaperContext = createContext<ThemeWallpaperContextValue | null>(null);
const TranscodeProgressContext = createContext<TranscodeProgressEvent | null>(null);

function makeMediaId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function ThemeWallpaperProvider({
  ready,
  children,
}: {
  ready: boolean;
  children: ReactNode;
}) {
  const { pushToast } = useToastActions();

  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>('light');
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
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const passthroughRef = useRef<boolean>(false);
  passthroughRef.current = systemWallpaperStatus.passthroughActive;
  const webMediaPromiseRef = useRef<Promise<void> | null>(null);
  const progressClearTimerRef = useRef<number | null>(null);

  const hydrateThemeState = useCallback(
    (nextSettings: AppSettings, initialBlobs: MediaBlobRecord[]) => {
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      setMediaBlobs(initialBlobs);
      setAllWebMediaLoaded(false);
    },
    [],
  );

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
    const next = applyThemeToDom(
      settings.theme,
      settings.accentColor,
      settings.wallpaper,
      systemWallpaperStatus.passthroughActive,
    );
    setEffectiveTheme(next);
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setEffectiveTheme(
        applyThemeToDom(
          'system',
          settings.accentColor,
          settings.wallpaper,
          passthroughRef.current,
        ),
      );
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [
    settings.theme,
    settings.accentColor,
    settings.wallpaper,
    systemWallpaperStatus.passthroughActive,
  ]);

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
        const applied = applyTranscodeCrashRecovery(settingsRef.current, recovery.crashedId);
        if (applied.changed) {
          settingsRef.current = applied.nextSettings;
          setSettings(applied.nextSettings);
          void dbSaveSettings(applied.nextSettings);
        }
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

    if (!Capacitor.isNativePlatform()) {
      return () => {
        alive = false;
        removeProgress();
        if (progressClearTimerRef.current) {
          window.clearTimeout(progressClearTimerRef.current);
          progressClearTimerRef.current = null;
        }
      };
    }

    const listenerPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      void wallpaperBridge.getSystemWallpaperStatus().then((status) => {
        if (alive) setSystemWallpaperStatus(status);
      });
    });

    return () => {
      alive = false;
      removeProgress();
      if (progressClearTimerRef.current) {
        window.clearTimeout(progressClearTimerRef.current);
        progressClearTimerRef.current = null;
      }
      void listenerPromise.then((h) => h.remove());
    };
  }, [ready]);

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
      for (const url of urlRegistryRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      urlRegistryRef.current.clear();
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const ensureFocusModuleEnabled = useCallback(() => {
    setSettings((prev) => {
      if (prev.enabledModules.includes('focus')) return prev;
      const next: AppSettings = {
        ...prev,
        enabledModules: ['focus' as const, ...prev.enabledModules],
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const updateFocusScreen = useCallback(async (patch: Partial<AppSettings['focusScreen']>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        focusScreen: {
          ...prev.focusScreen,
          ...patch,
        },
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const updateWallpaper = useCallback(async (patch: Partial<GlobalWallpaperSettings>) => {
    setSettings((prev) => {
      const merged = normalizeWallpaperSettings({
        ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
        ...patch,
      });
      const next: AppSettings = {
        ...prev,
        wallpaper: merged,
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const selectGlobalWallpaper = useCallback(
    async (
      source: GlobalWallpaperSource,
      selectedId: string,
      options?: { isForceLockActive?: boolean },
    ) => {
      const prev = settingsRef.current;
      const currentSource = prev.wallpaper?.source ?? 'none';
      const touchesPassthrough = currentSource === 'system-live' || source === 'system-live';
      if (touchesPassthrough && options?.isForceLockActive) {
        pushToast('强制锁机专注期间禁止切换系统动态壁纸透传', 'error');
        return;
      }

      const nextWallpaper = normalizeWallpaperSettings({
        ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
        source,
        selectedId,
      });
      const next: AppSettings = {
        ...prev,
        wallpaper: nextWallpaper,
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      setSettings(next);
      await dbSaveSettings(next);

      if (Capacitor.isNativePlatform() && touchesPassthrough) {
        const isDark = resolveEffectiveTheme(next.theme) === 'dark';
        const targetEnabled = source === 'system-live';
        try {
          const res = await wallpaperBridge.setSystemWallpaperPassthrough(targetEnabled, isDark);
          if (res.changed) {
            pushToast(
              targetEnabled ? '正在开启系统动态壁纸透传…' : '正在恢复纯色窗口…',
              'info',
            );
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
    [pushToast],
  );

  const importNativeWallpaper = useCallback(async (): Promise<NativeWallpaperItem | null> => {
    if (!isNativeWallpaperSupported()) return null;
    try {
      const res = await wallpaperBridge.importNativeWallpaper();
      if (res.cancelled || !res.item) return null;
      if (Array.isArray(res.items)) setNativeWallpapers(res.items);
      if (typeof res.storageBytes === 'number') setNativeStorageBytes(res.storageBytes);
      const tag = res.item.originTag === 'mpkg-video'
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
  }, [pushToast]);

  const deleteNativeWallpaper = useCallback(
    async (id: string) => {
      try {
        const res = await wallpaperBridge.deleteNativeWallpaper(id);
        setNativeWallpapers(res.items);
        setNativeStorageBytes(res.storageBytes);
        setSettings((prev) => {
          const fsPatch: Partial<AppSettings['focusScreen']> = {};
          if (prev.focusScreen.sceneId === id) fsPatch.sceneId = 'study-snow';
          const wpReset = prev.wallpaper?.source === 'local' && prev.wallpaper.selectedId === id;
          if (Object.keys(fsPatch).length === 0 && !wpReset) return prev;
          const next: AppSettings = {
            ...prev,
            focusScreen: { ...prev.focusScreen, ...fsPatch },
            wallpaper: wpReset
              ? { ...prev.wallpaper, source: 'none', selectedId: '' }
              : prev.wallpaper,
            updatedAt: Date.now(),
          };
          settingsRef.current = next;
          void dbSaveSettings(next);
          return next;
        });
        pushToast('已删除壁纸并释放私有存储空间', 'info');
      } catch {
        pushToast('删除原生壁纸失败', 'error');
      }
    },
    [pushToast],
  );

  const transcodeFolderWallpaper = useCallback(
    async (
      id: string,
      options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
    ): Promise<{
      mediaUrl: string;
      thumbUrl?: string;
      cached: boolean;
      format?: TranscodeTargetFormat;
    } | null> => {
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
        if (msg !== 'CANCELLED' && !msg.includes('取消')) {
          pushToast(msg, 'error');
        }
        return null;
      }
    },
    [pushToast],
  );

  const retranscodeNativeWallpaper = useCallback(
    async (
      id: string,
      options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
    ): Promise<NativeWallpaperItem | null> => {
      if (!isNativeWallpaperSupported()) return null;
      try {
        const res = await wallpaperBridge.retranscodeNativeWallpaper(id, options);
        setNativeWallpapers(
          res.items.map((item) => (item.id === res.item.id ? res.item : item)),
        );
        setNativeStorageBytes(res.storageBytes);
        return res.item;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '强制重转失败';
        if (msg !== 'CANCELLED' && !msg.includes('取消')) {
          pushToast(msg, 'error');
        }
        return null;
      }
    },
    [pushToast],
  );

  const cancelTranscode = useCallback(async () => {
    await wallpaperBridge.cancelTranscode();
    pushToast('已取消视频转码', 'info');
  }, [pushToast]);

  const refreshNativeStorageStats = useCallback(async () => {
    const stats = await wallpaperBridge.getWallpaperStorageStats();
    setNativeStorageBytes(stats.bytes);
    return stats;
  }, []);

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
          added.skippedSceneCount > 0
            ? `（已跳过 ${added.skippedSceneCount} 个 3D 场景包）`
            : '';
        pushToast(`已扫描「${added.displayName}」，共识别 ${added.itemCount} 项媒体${sceneHint}`, 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '选择文件夹失败', 'error');
    } finally {
      setFolderLoading(false);
    }
  }, [pushToast]);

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
  }, [pushToast]);

  const removeWallpaperFolder = useCallback(
    async (folderId: string) => {
      setFolderLoading(true);
      try {
        const res = await wallpaperBridge.removeWallpaperFolder(folderId);
        setFolderBindings(res.bindings);
        setFolderWallpapers(res.items);
        const cur = settingsRef.current.wallpaper;
        if (cur?.source === 'folder' && !res.items.some((item) => item.id === cur.selectedId)) {
          const next: AppSettings = {
            ...settingsRef.current,
            wallpaper: { ...cur, source: 'none', selectedId: '' },
            updatedAt: Date.now(),
          };
          settingsRef.current = next;
          setSettings(next);
          await dbSaveSettings(next);
        }
        pushToast('已移除壁纸目录绑定', 'info');
      } catch {
        pushToast('移除目录失败', 'error');
      } finally {
        setFolderLoading(false);
      }
    },
    [pushToast],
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

  const importMediaFile = useCallback(
    async (file: File, kind: MediaBlobKind): Promise<MediaBlobRecord | null> => {
      if (kind !== 'audio' && isMpkgFile(file.name)) {
        const parsed = await parseMpkgFile(file, file.name);
        if (!parsed.ok) {
          pushToast(parsed.message, 'error');
          return null;
        }
        const maxBytes = parsed.mediaKind === 'wallpaper-video' ? 80 * 1024 * 1024 : 20 * 1024 * 1024;
        if (parsed.sizeBytes > maxBytes) {
          pushToast(`提取的媒体过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`, 'error');
          return null;
        }
        const record: MediaBlobRecord = {
          id: `custom:${parsed.mediaKind}:${makeMediaId('media')}`,
          kind: parsed.mediaKind,
          name: parsed.title,
          mimeType: parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
          blob: parsed.blob,
          thumbDataUrl: parsed.thumbDataUrl,
          originTag: parsed.originTag,
          createdAt: Date.now(),
        };
        await dbSaveMediaBlob(record);
        setMediaBlobs((prev) => [record, ...prev]);
        pushToast(`已从 MPKG 解析导入「${record.name}」`, 'success');
        return record;
      }

      const resolvedKind: MediaBlobKind =
        kind === 'audio' ? 'audio' : inferWallpaperMediaKind(file.name, file.type);
      const maxBytes = resolvedKind === 'wallpaper-video' ? 80 * 1024 * 1024 : 20 * 1024 * 1024;
      if (file.size > maxBytes) {
        pushToast(`文件过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`, 'error');
        return null;
      }
      const fallbackMime =
        resolvedKind === 'audio'
          ? 'audio/mpeg'
          : guessMimeType(file.name, resolvedKind === 'wallpaper-video' ? 'video' : 'image');
      const originTag =
        resolvedKind === 'wallpaper-video'
          ? 'local-video'
          : resolvedKind === 'wallpaper-image'
            ? isGifMedia(file.name, file.type)
              ? 'local-gif'
              : 'local-image'
            : undefined;
      const record: MediaBlobRecord = {
        id: `custom:${resolvedKind}:${makeMediaId('media')}`,
        kind: resolvedKind,
        name: file.name.replace(/\.[^.]+$/, '') || '自定义素材',
        mimeType: file.type && file.type !== 'application/octet-stream' ? file.type : fallbackMime,
        sizeBytes: file.size,
        blob: file,
        originTag,
        createdAt: Date.now(),
      };
      await dbSaveMediaBlob(record);
      setMediaBlobs((prev) => [record, ...prev]);
      pushToast(`已导入「${record.name}」`, 'success');
      return record;
    },
    [pushToast],
  );

  const deleteMediaBlob = useCallback(async (id: string) => {
    await dbDeleteMediaBlob(id);
    setMediaBlobs((prev) => prev.filter((item) => item.id !== id));
    setSettings((prev) => {
      const fsPatch: Partial<AppSettings['focusScreen']> = {};
      if (prev.focusScreen.sceneId === id) fsPatch.sceneId = 'study-snow';
      if (prev.focusScreen.ambientSound === id) fsPatch.ambientSound = 'none';
      const wpReset = prev.wallpaper?.source === 'local' && prev.wallpaper.selectedId === id;
      if (Object.keys(fsPatch).length === 0 && !wpReset) return prev;
      const next: AppSettings = {
        ...prev,
        focusScreen: { ...prev.focusScreen, ...fsPatch },
        wallpaper: wpReset
          ? { ...prev.wallpaper, source: 'none', selectedId: '' }
          : prev.wallpaper,
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const syncPassthroughAfterRestore = useCallback((nextSettings: AppSettings) => {
    if (
      Capacitor.isNativePlatform() &&
      passthroughRef.current &&
      nextSettings.wallpaper.source !== 'system-live'
    ) {
      void wallpaperBridge.setSystemWallpaperPassthrough(
        false,
        resolveEffectiveTheme(nextSettings.theme) === 'dark',
      );
    }
  }, []);

  const value = useMemo<ThemeWallpaperContextValue>(
    () => ({
      settings,
      effectiveTheme,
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
      hydrateThemeState,
      updateSettings,
      updateFocusScreen,
      updateWallpaper,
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
      importMediaFile,
      deleteMediaBlob,
      syncPassthroughAfterRestore,
      ensureFocusModuleEnabled,
    }),
    [
      allWebMediaLoaded,
      cancelTranscode,
      deleteMediaBlob,
      deleteNativeWallpaper,
      effectiveTheme,
      ensureAllWebMediaLoaded,
      ensureFocusModuleEnabled,
      folderBindings,
      folderLoading,
      folderWallpapers,
      hydrateThemeState,
      importMediaFile,
      importNativeWallpaper,
      mediaBlobs,
      mediaUrlMap,
      nativeStorageBytes,
      nativeWallpapers,
      openLiveWallpaperChooser,
      openWallpaperEngine,
      pickWallpaperFolder,
      refreshNativeStorageStats,
      refreshWallpaperFolders,
      removeWallpaperFolder,
      retranscodeNativeWallpaper,
      selectGlobalWallpaper,
      settings,
      syncPassthroughAfterRestore,
      systemWallpaperStatus,
      transcodeFolderWallpaper,
      updateFocusScreen,
      updateSettings,
      updateWallpaper,
    ],
  );

  return (
    <TranscodeProgressContext.Provider value={transcodeProgress}>
      <ThemeWallpaperContext.Provider value={value}>{children}</ThemeWallpaperContext.Provider>
    </TranscodeProgressContext.Provider>
  );
}

export function useThemeWallpaper(): ThemeWallpaperContextValue {
  const ctx = useContext(ThemeWallpaperContext);
  if (!ctx) throw new Error('useThemeWallpaper 必须在 ThemeWallpaperProvider 内使用');
  return ctx;
}

export function useTranscodeProgress(): TranscodeProgressEvent | null {
  return useContext(TranscodeProgressContext);
}
