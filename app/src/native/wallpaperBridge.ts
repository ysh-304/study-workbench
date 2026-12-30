import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  FolderWallpaperItem,
  SystemWallpaperStatus,
  WallpaperFolderBinding,
} from '../types/models';

export interface FolderScanResponse {
  cancelled?: boolean;
  addedFolderId?: string;
  bindings: WallpaperFolderBinding[];
  items: FolderWallpaperItem[];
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
};
