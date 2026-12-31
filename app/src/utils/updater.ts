import { isNativePlatform } from '../native/platform';
import {
  addDownloadProgressListener,
  nativeCanInstall,
  nativeCheckCachedApk,
  nativeDownloadAndVerifyApk,
  nativeFetchText,
  nativeInstallApk,
  nativeOpenInstallSettings,
  nativeSaveApkToDownloads,
  nativeShareApk,
  type CachedApkResult,
} from '../native/updaterBridge';
import {
  buildApkCandidateUrls,
  buildUpdateCheckTasks,
  compareVersions,
  createFallbackCurrentReleaseInfo,
  isAllowedGithubExternalUrl,
  parseGithubReleasePayload,
  parseVersionJsonPayload,
  sortReleaseInfos,
  type RemoteReleaseInfo,
} from './updaterSources';

export {
  buildApkCandidateUrls,
  compareVersions,
  createFallbackCurrentReleaseInfo,
  isAllowedGithubExternalUrl,
  type CachedApkResult,
  type RemoteReleaseInfo,
};

export const AUTO_UPDATE_STORAGE_KEY = 'swb_auto_update_enabled';
export const IGNORED_UPDATE_VERSION_KEY = 'swb_ignored_update_version';

export function getAutoUpdateEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoUpdateEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {}
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchJsonSmart(url: string, timeoutMs = 4500): Promise<unknown> {
  if (isNativePlatform()) {
    const body = await nativeFetchText(url, timeoutMs);
    return JSON.parse(body) as unknown;
  }
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function checkForAppUpdate(): Promise<
  { ok: true; info: RemoteReleaseInfo } | { ok: false; error: string }
> {
  const tasks = buildUpdateCheckTasks(isNativePlatform(), Date.now());

  return new Promise((resolve) => {
    const validInfos: RemoteReleaseInfo[] = [];
    let settledCount = 0;
    let finished = false;
    let earlyTimer: number | null = null;

    const finalize = () => {
      if (finished) return;
      finished = true;
      if (earlyTimer !== null) {
        window.clearTimeout(earlyTimer);
        earlyTimer = null;
      }
      if (validInfos.length === 0) {
        resolve({ ok: false, error: '暂时无法连接更新源，请检查网络后重试' });
        return;
      }
      resolve({ ok: true, info: sortReleaseInfos(validInfos)[0] });
    };

    tasks.forEach((task) => {
      fetchJsonSmart(task.url, 4500)
        .then((payload) => {
          const parsed =
            task.kind === 'github'
              ? parseGithubReleasePayload(payload)
              : parseVersionJsonPayload(payload);
          if (parsed) {
            validInfos.push(parsed);
            if (parsed.hasUpdate && earlyTimer === null && !finished) {
              earlyTimer = window.setTimeout(finalize, 900);
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          settledCount += 1;
          if (settledCount === tasks.length) finalize();
        });
    });
  });
}

export function openExternalDownload(url: string): void {
  if (!isAllowedGithubExternalUrl(url)) return;
  if (isNativePlatform()) {
    window.location.href = url;
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export const checkNativeInstallPermission = nativeCanInstall;
export const requestNativeInstallPermission = nativeOpenInstallSettings;

let lastCachedApk: CachedApkResult | null = null;
let inFlightDownload: Promise<
  { ok: true; cached: CachedApkResult } | { ok: false; message: string }
> | null = null;

export function getCachedApkForVersion(version: string): CachedApkResult | null {
  if (lastCachedApk && lastCachedApk.version === version) return lastCachedApk;
  return null;
}

export async function downloadVerifiedApkInApp(
  info: RemoteReleaseInfo,
  onProgress: (pct: number, stageText: string) => void,
): Promise<{ ok: true; cached: CachedApkResult } | { ok: false; message: string }> {
  const existing = getCachedApkForVersion(info.version);
  if (existing) {
    if (isNativePlatform()) {
      if (await nativeCheckCachedApk(existing.filePath)) {
        onProgress(100, '安装包已在本地校验就绪');
        return { ok: true, cached: existing };
      }
      lastCachedApk = null;
    } else {
      onProgress(100, '安装包已在本地校验就绪');
      return { ok: true, cached: existing };
    }
  }

  if (!isNativePlatform()) {
    if (isAllowedGithubExternalUrl(info.releasePageUrl)) {
      openExternalDownload(info.releasePageUrl);
    }
    return {
      ok: false,
      message: '当前为网页预览模式，已打开 GitHub 发布页（安卓客户端支持应用内五重校验直装）',
    };
  }

  if (inFlightDownload) return inFlightDownload;

  const fileName = `学习工作台-v${info.version}.apk`;
  inFlightDownload = (async () => {
    let listener: { remove: () => Promise<void> } | null = null;
    try {
      listener = await addDownloadProgressListener((evt) => {
        onProgress(
          typeof evt.percent === 'number' ? evt.percent : 10,
          evt.stage || '正在下载更新包…',
        );
      });

      onProgress(2, '正在连接高速更新节点…');
      const dlRes = await nativeDownloadAndVerifyApk({
        urls:
          info.candidateUrls && info.candidateUrls.length > 0
            ? info.candidateUrls
            : buildApkCandidateUrls(info.apkUrl),
        fileName,
        expectedSha256: info.apkSha256,
      });

      const cached: CachedApkResult = {
        version: info.version,
        filePath: dlRes.filePath,
        contentUri: dlRes.contentUri,
        sizeBytes: dlRes.sizeBytes,
      };
      lastCachedApk = cached;
      onProgress(100, '安装包五重校验通过');
      return { ok: true as const, cached };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络异常';
      return {
        ok: false as const,
        message: `${msg}（可切换网络或使用下方备用通道）`,
      };
    } finally {
      if (listener) await listener.remove().catch(() => {});
      inFlightDownload = null;
    }
  })();

  return inFlightDownload;
}

export async function triggerNativeApkInstall(
  filePath: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await nativeInstallApk(filePath);
    if (res.started) {
      return { ok: true, message: '已调起系统安装界面，确认更新即可保留本地数据升级' };
    }
    if (res.granted === false) {
      return { ok: false, message: '请先开启「允许学习工作台安装应用」，再点击立即安装' };
    }
    return { ok: true, message: '已请求系统安装器，请按提示完成升级' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '未知错误';
    if (msg.includes('不存在')) lastCachedApk = null;
    return {
      ok: false,
      message: `系统安装器被拦截：${msg}，可使用转发到 QQ 或存到 Download 目录`,
    };
  }
}

export async function shareVerifiedApkToQQ(
  cached: CachedApkResult,
): Promise<{ ok: boolean; message: string }> {
  try {
    await nativeShareApk({
      title: `学习工作台 v${cached.version} 更新包`,
      text: `学习工作台 v${cached.version} 安装包`,
      url: cached.contentUri,
      dialogTitle: '选择发送给 QQ「我的电脑」安装',
    });
    return { ok: true, message: '请在分享面板选择 QQ 发送后点击安装' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '取消分享';
    return { ok: false, message: `未完成分享：${msg}` };
  }
}

export async function saveVerifiedApkToPhoneDownloads(
  cached: CachedApkResult,
): Promise<{ ok: boolean; message: string }> {
  try {
    const fileName = `学习工作台-v${cached.version}.apk`;
    const res = await nativeSaveApkToDownloads(cached.filePath, fileName);
    return { ok: true, message: `已保存至文件管理 ${res.savedPath}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '保存失败';
    return { ok: false, message: `保存失败：${msg}` };
  }
}
