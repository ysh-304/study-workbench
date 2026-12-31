import type {
  FolderWallpaperItem,
  NativeWallpaperItem,
  SystemWallpaperStatus,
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

export interface MediaStreamConfigResponse {
  selftestUrl: string;
  rangePreSeekMode: boolean;
  selftestCompleted: boolean;
  selftestSummary: string;
}

export interface WallpaperCompatProbeResult {
  id: string;
  found: boolean;
  optimized: boolean;
  compatible: boolean;
  reason: string;
  width: number;
  height: number;
  frameRate: number;
  durationMs: number;
  videoMime: string;
  elapsedMs: number;
}

export const DEFAULT_SYSTEM_WALLPAPER_STATUS: SystemWallpaperStatus = {
  supported: false,
  passthroughActive: false,
  weInstalled: false,
  isLiveWallpaper: false,
  activePackage: null,
  activeLabel: null,
};
