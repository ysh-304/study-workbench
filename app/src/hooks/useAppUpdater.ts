import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { APP_VERSION } from '../constants/version';
import {
  IGNORED_UPDATE_VERSION_KEY,
  checkForAppUpdate,
  createFallbackCurrentReleaseInfo,
  getAutoUpdateEnabled,
  setAutoUpdateEnabled,
  type RemoteReleaseInfo,
} from '../utils/updater';

const AUTO_CHECK_COOLDOWN_MS = 60_000;

export interface AppUpdaterController {
  autoUpdateEnabled: boolean;
  updateModalOpen: boolean;
  setUpdateModalOpen: (open: boolean) => void;
  checkingUpdate: boolean;
  latestRelease: RemoteReleaseInfo | null;
  hasUpdateBadge: boolean;
  toggleAutoUpdate: (enabled: boolean) => void;
  openUpdaterPanel: () => Promise<void>;
  manualCheckUpdate: () => Promise<void>;
  ignoreVersion: (version: string) => void;
}

export function useAppUpdater(
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void,
): AppUpdaterController {
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(() =>
    getAutoUpdateEnabled(),
  );
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [latestRelease, setLatestRelease] = useState<RemoteReleaseInfo | null>(null);

  const lastAutoCheckAtRef = useRef(0);
  const autoCheckInFlightRef = useRef(false);

  const runSilentAutoCheck = useCallback(async (force: boolean) => {
    if (autoCheckInFlightRef.current) return;
    const now = Date.now();
    if (!force && now - lastAutoCheckAtRef.current < AUTO_CHECK_COOLDOWN_MS) return;
    lastAutoCheckAtRef.current = now;
    autoCheckInFlightRef.current = true;
    try {
      const res = await checkForAppUpdate();
      if (!res.ok) return;
      setLatestRelease(res.info);
      if (res.info.hasUpdate) {
        try {
          const ignored = localStorage.getItem(IGNORED_UPDATE_VERSION_KEY);
          if (ignored !== res.info.version) setUpdateModalOpen(true);
        } catch {
          setUpdateModalOpen(true);
        }
      }
    } finally {
      autoCheckInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!autoUpdateEnabled) return;
    const timer = window.setTimeout(() => {
      void runSilentAutoCheck(true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [autoUpdateEnabled, runSilentAutoCheck]);

  useEffect(() => {
    if (!autoUpdateEnabled) return;
    if (Capacitor.isNativePlatform()) {
      const listenerPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void runSilentAutoCheck(false);
      });
      return () => {
        listenerPromise.then((handle) => handle.remove()).catch(() => {});
      };
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSilentAutoCheck(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [autoUpdateEnabled, runSilentAutoCheck]);

  const toggleAutoUpdate = useCallback(
    (nextEnabled: boolean) => {
      setAutoUpdateEnabledState(nextEnabled);
      setAutoUpdateEnabled(nextEnabled);
      showToast(
        nextEnabled ? '已开启启动与切回前台自动检测' : '已关闭自动检测，仍可手动检查更新',
        'info',
      );
    },
    [showToast],
  );

  const openUpdaterPanel = useCallback(async () => {
    if (latestRelease?.hasUpdate) {
      setUpdateModalOpen(true);
      return;
    }
    setCheckingUpdate(true);
    const res = await checkForAppUpdate();
    setCheckingUpdate(false);
    setLatestRelease(res.ok ? res.info : createFallbackCurrentReleaseInfo());
    setUpdateModalOpen(true);
  }, [latestRelease]);

  const manualCheckUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    const res = await checkForAppUpdate();
    setCheckingUpdate(false);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    setLatestRelease(res.info);
    if (res.info.hasUpdate) {
      setUpdateModalOpen(true);
    } else {
      showToast(`当前已是最新版本 v${APP_VERSION}`, 'success');
    }
  }, [checkingUpdate, showToast]);

  const ignoreVersion = useCallback(
    (ver: string) => {
      try {
        localStorage.setItem(IGNORED_UPDATE_VERSION_KEY, ver);
      } catch {}
      showToast(`已暂时忽略 v${ver} 提醒`, 'info');
    },
    [showToast],
  );

  return {
    autoUpdateEnabled,
    updateModalOpen,
    setUpdateModalOpen,
    checkingUpdate,
    latestRelease,
    hasUpdateBadge: Boolean(latestRelease?.hasUpdate),
    toggleAutoUpdate,
    openUpdaterPanel,
    manualCheckUpdate,
    ignoreVersion,
  };
}
