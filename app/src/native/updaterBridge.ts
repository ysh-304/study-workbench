import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { isNativePlatform } from './platform';

export interface CachedApkResult {
  version: string;
  filePath: string;
  contentUri: string;
  sizeBytes: number;
}

export interface DownloadProgressEvent {
  percent: number;
  stage?: string;
  downloadedBytes?: number;
  totalBytes?: number;
}

interface ApkUpdaterNativePlugin {
  canInstall(): Promise<{ granted: boolean }>;
  openInstallSettings(): Promise<{ granted: boolean; started?: boolean; error?: string }>;
  fetchText(options: { url: string; timeoutMs?: number }): Promise<{
    ok: boolean;
    status: number;
    body: string;
  }>;
  checkCachedApk(options: { filePath: string }): Promise<{ exists: boolean; sizeBytes: number }>;
  downloadAndVerifyApk(options: {
    urls: string[];
    fileName: string;
    expectedSha256?: string;
  }): Promise<{
    ok: boolean;
    filePath: string;
    contentUri: string;
    sizeBytes: number;
    usedUrl: string;
  }>;
  installApk(options: { filePath: string }): Promise<{
    started?: boolean;
    granted?: boolean;
    error?: string;
  }>;
  saveApkToDownloads(options: { filePath: string; fileName: string }): Promise<{
    ok: boolean;
    savedPath: string;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterNativePlugin>('ApkUpdater');

export async function nativeFetchText(url: string, timeoutMs = 4500): Promise<string> {
  const nativeRes = await ApkUpdater.fetchText({ url, timeoutMs });
  if (!nativeRes || typeof nativeRes.body !== 'string') {
    throw new Error('原生更新请求未返回有效内容');
  }
  return nativeRes.body;
}

export async function nativeCanInstall(): Promise<boolean> {
  if (!isNativePlatform()) return true;
  try {
    return Boolean((await ApkUpdater.canInstall()).granted);
  } catch {
    return false;
  }
}

export async function nativeOpenInstallSettings(): Promise<boolean> {
  if (!isNativePlatform()) return true;
  try {
    return Boolean((await ApkUpdater.openInstallSettings()).granted);
  } catch {
    return false;
  }
}

export async function nativeCheckCachedApk(filePath: string): Promise<boolean> {
  if (!isNativePlatform()) return true;
  try {
    const check = await ApkUpdater.checkCachedApk({ filePath });
    return Boolean(check?.exists);
  } catch {
    return false;
  }
}

export function addDownloadProgressListener(
  handler: (event: DownloadProgressEvent) => void,
): Promise<PluginListenerHandle> {
  return ApkUpdater.addListener('downloadProgress', handler);
}

export function nativeDownloadAndVerifyApk(options: {
  urls: string[];
  fileName: string;
  expectedSha256?: string;
}) {
  return ApkUpdater.downloadAndVerifyApk(options);
}

export function nativeInstallApk(filePath: string) {
  return ApkUpdater.installApk({ filePath });
}

export function nativeSaveApkToDownloads(filePath: string, fileName: string) {
  return ApkUpdater.saveApkToDownloads({ filePath, fileName });
}

export function nativeShareApk(options: {
  title: string;
  text: string;
  url: string;
  dialogTitle: string;
}) {
  return Share.share(options);
}
