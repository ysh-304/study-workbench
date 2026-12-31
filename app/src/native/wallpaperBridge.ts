import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  CrashDiagnosticsReport,
  FolderWallpaperItem,
  NativeWallpaperItem,
  SystemWallpaperStatus,
  TranscodeProgressEvent,
  TranscodeRecoveryState,
  TranscodeTargetFormat,
  WallpaperFolderBinding,
} from '../types/models';

export interface FolderScanResponse {
  cancelled?: boolean;
  addedFolderId?: string;
  bindings: WallpaperFolderBinding[];
  items: FolderWallpaperItem[];
}

export interface NativeListResponse {
  items: NativeWallpaperItem[];
  storageBytes: number;
}

export interface NativeImportResponse {
  cancelled?: boolean;
  item?: NativeWallpaperItem;
  items?: NativeWallpaperItem[];
  storageBytes?: number;
}

export interface TranscodeFolderResponse {
  id: string;
  mediaUrl: string;
  thumbUrl?: string;
  optimized: boolean;
  cached: boolean;
  engine?: string;
  format?: TranscodeTargetFormat;
  storageBytes: number;
}

export interface RetranscodeNativeResponse {
  item: NativeWallpaperItem;
  items: NativeWallpaperItem[];
  storageBytes: number;
  engine?: string;
  format?: TranscodeTargetFormat;
}

export interface WallpaperStorageStatsResponse {
  bytes: number;
  nativeCount: number;
  cacheCount: number;
}

interface WallpaperBridgeNative {
  getSystemWallpaperStatus(): Promise<SystemWallpaperStatus>;
  setSystemWallpaperPassthrough(options: {
    enabled: boolean;
    isDark?: boolean;
  }): Promise<{ changed: boolean; applied: boolean }>;
  openWallpaperEngine(): Promise<{ opened: string }>;
  openLiveWallpaperChooser(): Promise<{ opened: string }>;
  pickWallpaperFolder(): Promise<FolderScanResponse>;
  listFolderWallpapers(): Promise<FolderScanResponse>;
  refreshWallpaperFolders(): Promise<FolderScanResponse>;
  removeWallpaperFolder(options: { folderId: string }): Promise<FolderScanResponse>;
  listNativeWallpapers(): Promise<NativeListResponse>;
  importNativeWallpaper(): Promise<NativeImportResponse>;
  deleteNativeWallpaper(options: { id: string }): Promise<NativeListResponse>;
  transcodeFolderWallpaper(options: {
    id: string;
    force?: boolean;
    targetFormat?: TranscodeTargetFormat;
  }): Promise<TranscodeFolderResponse>;
  retranscodeNativeWallpaper(options: {
    id: string;
    force?: boolean;
    targetFormat?: TranscodeTargetFormat;
  }): Promise<RetranscodeNativeResponse>;
  cancelTranscode(): Promise<{ ok: boolean }>;
  getWallpaperStorageStats(): Promise<WallpaperStorageStatsResponse>;
  consumeTranscodeRecovery(): Promise<TranscodeRecoveryState>;
  getCrashDiagnostics(): Promise<CrashDiagnosticsReport>;
  addListener(
    eventName: 'transcodeProgress',
    listenerFunc: (event: TranscodeProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const nativePlugin = registerPlugin<WallpaperBridgeNative>('WallpaperBridge');

export const DEFAULT_SYSTEM_WALLPAPER_STATUS: SystemWallpaperStatus = {
  supported: false,
  passthroughActive: false,
  weInstalled: false,
  isLiveWallpaper: false,
  activePackage: null,
  activeLabel: null,
};

export const isNativeWallpaperSupported = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const wallpaperBridge = {
  async getSystemWallpaperStatus(): Promise<SystemWallpaperStatus> {
    if (!isNativeWallpaperSupported()) return DEFAULT_SYSTEM_WALLPAPER_STATUS;
    try {
      return await nativePlugin.getSystemWallpaperStatus();
    } catch {
      return { ...DEFAULT_SYSTEM_WALLPAPER_STATUS, supported: true };
    }
  },

  async setSystemWallpaperPassthrough(
    enabled: boolean,
    isDark: boolean,
  ): Promise<{ changed: boolean; applied: boolean }> {
    if (!isNativeWallpaperSupported()) {
      return { changed: false, applied: false };
    }
    return nativePlugin.setSystemWallpaperPassthrough({ enabled, isDark });
  },

  async openWallpaperEngine(): Promise<{ opened: string }> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 设备支持拉起 Wallpaper Engine');
    }
    return nativePlugin.openWallpaperEngine();
  },

  async openLiveWallpaperChooser(): Promise<{ opened: string }> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 设备支持打开系统动态壁纸选择器');
    }
    return nativePlugin.openLiveWallpaperChooser();
  },

  async pickWallpaperFolder(): Promise<FolderScanResponse> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 设备支持授权扫描公共文件夹，Web 端请直接导入本地图片或视频');
    }
    return nativePlugin.pickWallpaperFolder();
  },

  async listFolderWallpapers(): Promise<FolderScanResponse> {
    if (!isNativeWallpaperSupported()) {
      return { bindings: [], items: [] };
    }
    try {
      return await nativePlugin.listFolderWallpapers();
    } catch {
      return { bindings: [], items: [] };
    }
  },

  async refreshWallpaperFolders(): Promise<FolderScanResponse> {
    if (!isNativeWallpaperSupported()) {
      return { bindings: [], items: [] };
    }
    return nativePlugin.refreshWallpaperFolders();
  },

  async removeWallpaperFolder(folderId: string): Promise<FolderScanResponse> {
    if (!isNativeWallpaperSupported()) {
      return { bindings: [], items: [] };
    }
    return nativePlugin.removeWallpaperFolder({ folderId });
  },

  async listNativeWallpapers(): Promise<NativeListResponse> {
    if (!isNativeWallpaperSupported()) {
      return { items: [], storageBytes: 0 };
    }
    try {
      return await nativePlugin.listNativeWallpapers();
    } catch {
      return { items: [], storageBytes: 0 };
    }
  },

  async importNativeWallpaper(): Promise<NativeImportResponse> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 原生环境支持 FFmpeg 自动转码导入');
    }
    return nativePlugin.importNativeWallpaper();
  },

  async deleteNativeWallpaper(id: string): Promise<NativeListResponse> {
    if (!isNativeWallpaperSupported()) {
      return { items: [], storageBytes: 0 };
    }
    return nativePlugin.deleteNativeWallpaper({ id });
  },

  async transcodeFolderWallpaper(
    id: string,
    options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
  ): Promise<TranscodeFolderResponse> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 原生环境支持自动转码修复');
    }
    return nativePlugin.transcodeFolderWallpaper({
      id,
      force: options?.force ?? false,
      targetFormat: options?.targetFormat ?? 'mp4',
    });
  },

  async retranscodeNativeWallpaper(
    id: string,
    options?: { force?: boolean; targetFormat?: TranscodeTargetFormat },
  ): Promise<RetranscodeNativeResponse> {
    if (!isNativeWallpaperSupported()) {
      throw new Error('仅 Android 原生环境支持强制重转');
    }
    return nativePlugin.retranscodeNativeWallpaper({
      id,
      force: options?.force ?? true,
      targetFormat: options?.targetFormat ?? 'mp4',
    });
  },

  async cancelTranscode(): Promise<void> {
    if (!isNativeWallpaperSupported()) return;
    await nativePlugin.cancelTranscode().catch(() => {});
  },

  async getWallpaperStorageStats(): Promise<WallpaperStorageStatsResponse> {
    if (!isNativeWallpaperSupported()) {
      return { bytes: 0, nativeCount: 0, cacheCount: 0 };
    }
    try {
      return await nativePlugin.getWallpaperStorageStats();
    } catch {
      return { bytes: 0, nativeCount: 0, cacheCount: 0 };
    }
  },

  async consumeTranscodeRecovery(): Promise<TranscodeRecoveryState> {
    if (!isNativeWallpaperSupported()) {
      return {
        recovered: false,
        crashedId: '',
        title: '',
        reason: '',
        crashedAt: 0,
        failedRecords: [],
      };
    }
    try {
      return await nativePlugin.consumeTranscodeRecovery();
    } catch {
      return {
        recovered: false,
        crashedId: '',
        title: '',
        reason: '',
        crashedAt: 0,
        failedRecords: [],
      };
    }
  },

  async getCrashDiagnostics(): Promise<CrashDiagnosticsReport> {
    if (!isNativeWallpaperSupported()) {
      return {
        hasRecords: false,
        summary: '当前为 Web 预览环境，系统级崩溃退出日志仅在 Android 真机可采集',
        reportText:
          '=== 学习工作台 异常与崩溃诊断（Web 预览）===\n' +
          '说明：Android 真机版会采集主进程与 :transcoder 子进程的未捕获异常堆栈（last_crash.txt / last_transcoder_crash.txt）、转码熔断记录与 Android 11+ ApplicationExitInfo。\n',
        generatedAt: Date.now(),
      };
    }
    return nativePlugin.getCrashDiagnostics();
  },

  addTranscodeProgressListener(
    handler: (event: TranscodeProgressEvent) => void,
  ): () => void {
    if (!isNativeWallpaperSupported()) {
      return () => {};
    }
    let disposed = false;
    let handle: PluginListenerHandle | null = null;
    void nativePlugin
      .addListener('transcodeProgress', (ev) => {
        if (!disposed) handler(ev);
      })
      .then((h) => {
        if (disposed) {
          void h.remove();
        } else {
          handle = h;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) {
        void handle.remove();
        handle = null;
      }
    };
  },
};
