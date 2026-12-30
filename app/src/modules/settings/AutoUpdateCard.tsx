import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_OWNER,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
} from '../../constants/version';
import {
  checkNativeInstallPermission,
  openExternalDownload,
  requestNativeInstallPermission,
  type RemoteReleaseInfo,
} from '../../utils/updater';

interface AutoUpdateCardProps {
  autoUpdateEnabled: boolean;
  onToggleAutoUpdate: (enabled: boolean) => void;
  checkingUpdate: boolean;
  latestRelease: RemoteReleaseInfo | null;
  onCheckUpdate: () => void;
  onOpenUpdaterPanel: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function AutoUpdateCard({
  autoUpdateEnabled,
  onToggleAutoUpdate,
  checkingUpdate,
  latestRelease,
  onCheckUpdate,
  onOpenUpdaterPanel,
  onNotify,
}: AutoUpdateCardProps) {
  const [installPermGranted, setInstallPermGranted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    checkNativeInstallPermission()
      .then((granted) => setInstallPermGranted(granted))
      .catch(() => {});
  }, []);

  const handleGrantInstallPerm = async () => {
    const granted = await requestNativeInstallPermission();
    setInstallPermGranted(granted);
    onNotify(
      granted ? '已开启应用内直装权限' : '尚未开启应用内直装权限，可在更新时开启',
      granted ? 'success' : 'info',
    );
  };

  return (
    <section className="wb-card overflow-hidden divide-y divide-border-subtle">
      <div className="flex items-center justify-between gap-3 p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-txt">自动更新</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">
              v{APP_VERSION}
            </span>
            {latestRelease?.hasUpdate && (
              <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                新版 v{latestRelease.version}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-txt-muted">
            {autoUpdateEnabled
              ? '启动与切回前台 60 秒节流静默检测'
              : '已关闭自动检测，仅手动检查'}
          </div>
        </div>

        <input
          type="checkbox"
          aria-label="开关自动更新"
          checked={autoUpdateEnabled}
          onChange={(e) => onToggleAutoUpdate(e.target.checked)}
          className="h-5 w-5 shrink-0"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 bg-elevated/60 px-5 py-3.5">
        <div className="min-w-0 truncate text-xs text-txt-secondary">
          更新源：{GITHUB_OWNER}/{GITHUB_REPO}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenUpdaterPanel}
            className="wb-btn wb-btn-outline h-9 px-3 text-xs"
          >
            {latestRelease?.hasUpdate ? '立即升级' : '更新器'}
          </button>
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={onCheckUpdate}
            className="wb-btn wb-btn-primary h-9 px-3.5 text-xs"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{checkingUpdate ? '检测中…' : '检查更新'}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs text-txt-muted">
        {Capacitor.isNativePlatform() ? (
          installPermGranted ? (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              ✓ 已开启应用内直装权限
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleGrantInstallPerm()}
              className="font-semibold text-accent hover:underline"
            >
              开启应用内直接安装权限
            </button>
          )
        ) : (
          <span>7 源并发竞速 · 五重校验覆盖升级</span>
        )}

        <button
          type="button"
          onClick={() => openExternalDownload(GITHUB_RELEASES_URL)}
          className="inline-flex shrink-0 items-center gap-1 font-medium text-accent hover:underline"
        >
          <span>发布页</span>
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
