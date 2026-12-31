import { registerPlugin } from '@capacitor/core';
import { isNativePlatform } from './platform';

export interface FocusGuardPermissions {
  notificationGranted: boolean;
  overlayGranted: boolean;
  usageStatsGranted: boolean;
  batteryUnrestricted: boolean;
  accessibilityGranted: boolean;
  isXiaomiDevice: boolean;
}

export interface InstalledAppInfo {
  packageName: string;
  appName: string;
  isSystemApp: boolean;
  iconDataUrl?: string;
}

export interface FocusGuardStats {
  sessionId: string;
  distractionCount: number;
  distractionTotalMs: number;
  unlockedEarlyByPin: boolean;
  remainingMs?: number;
}

export interface StartFocusGuardOptions {
  sessionId: string;
  taskTitle: string;
  startedAtMs: number;
  endAtMs: number;
  strictMode: boolean;
  forceLock: boolean;
  leaveGraceSec: number;
  lockPin: string;
  pinMode: 'custom' | 'random';
  lockMotto: string;
  allowedPackages: string[];
  allowedAppNames: string[];
  soundEnabled: boolean;
  vibrateEnabled: boolean;
}

interface FocusGuardNative {
  checkPermissions(): Promise<FocusGuardPermissions>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openOverlaySettings(): Promise<{ granted: boolean }>;
  openUsageAccessSettings(): Promise<{ granted: boolean }>;
  openBatteryOptimizationSettings(): Promise<{ granted: boolean }>;
  openAccessibilitySettings(): Promise<{ granted: boolean }>;
  openAppDetailsSettings(): Promise<{ ok: boolean }>;
  listInstalledApps(): Promise<{ apps: InstalledAppInfo[] }>;
  launchApp(options: { packageName: string }): Promise<{ ok: boolean }>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<{ ok: boolean }>;
  isGuardRunning(): Promise<{ running: boolean; sessionId: string; remainingMs?: number }>;
  startGuard(options: StartFocusGuardOptions): Promise<{ ok: boolean }>;
  pauseGuard(): Promise<void>;
  resumeGuard(options: { endAtMs: number }): Promise<void>;
  stopGuard(): Promise<void>;
  consumeGuardStats(): Promise<FocusGuardStats>;
}

const FocusGuard = registerPlugin<FocusGuardNative>('FocusGuard');

export async function checkFocusGuardPermissions(): Promise<FocusGuardPermissions> {
  if (!isNativePlatform()) {
    const granted = typeof Notification !== 'undefined' ? Notification.permission === 'granted' : false;
    return {
      notificationGranted: granted,
      overlayGranted: false,
      usageStatsGranted: false,
      batteryUnrestricted: true,
      accessibilityGranted: false,
      isXiaomiDevice: false,
    };
  }
  try {
    const res = await FocusGuard.checkPermissions();
    return {
      notificationGranted: Boolean(res.notificationGranted),
      overlayGranted: Boolean(res.overlayGranted),
      usageStatsGranted: Boolean(res.usageStatsGranted),
      batteryUnrestricted: Boolean(res.batteryUnrestricted),
      accessibilityGranted: Boolean(res.accessibilityGranted),
      isXiaomiDevice: Boolean(res.isXiaomiDevice),
    };
  } catch {
    return {
      notificationGranted: false,
      overlayGranted: false,
      usageStatsGranted: false,
      batteryUnrestricted: false,
      accessibilityGranted: false,
      isXiaomiDevice: false,
    };
  }
}

export async function requestFocusNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) {
    if (typeof Notification === 'undefined') return false;
    try {
      return (await Notification.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  try {
    return Boolean((await FocusGuard.requestNotificationPermission()).granted);
  } catch {
    return false;
  }
}

export const openFocusOverlaySettings = async () => {
  if (!isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openOverlaySettings()).granted); } catch { return false; }
};

export const openFocusUsageAccessSettings = async () => {
  if (!isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openUsageAccessSettings()).granted); } catch { return false; }
};

export const openFocusBatteryOptimizationSettings = async () => {
  if (!isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openBatteryOptimizationSettings()).granted); } catch { return false; }
};

export const openFocusAccessibilitySettings = async () => {
  if (!isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openAccessibilitySettings()).granted); } catch { return false; }
};

export const openFocusAppDetailsSettings = async () => {
  if (!isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openAppDetailsSettings()).ok); } catch { return false; }
};

export async function listInstalledAndroidApps(): Promise<InstalledAppInfo[]> {
  if (!isNativePlatform()) return [];
  try {
    const res = await FocusGuard.listInstalledApps();
    return Array.isArray(res?.apps) ? res.apps : [];
  } catch {
    return [];
  }
}

export async function launchNativeApp(packageName: string): Promise<boolean> {
  if (!isNativePlatform() || !packageName) return false;
  try {
    return Boolean((await FocusGuard.launchApp({ packageName })).ok);
  } catch {
    return false;
  }
}

export async function getNativeGuardRemainingMs(sessionId: string): Promise<number | null> {
  if (!isNativePlatform()) return null;
  try {
    const res = await FocusGuard.isGuardRunning();
    if (!res?.running || res.sessionId !== sessionId) return null;
    return typeof res.remainingMs === 'number' && res.remainingMs >= 0 ? res.remainingMs : null;
  } catch {
    return null;
  }
}

export async function startNativeFocusGuard(options: StartFocusGuardOptions): Promise<void> {
  if (!isNativePlatform()) return;
  try { await FocusGuard.startGuard(options); } catch {}
}

export async function pauseNativeFocusGuard(): Promise<void> {
  if (!isNativePlatform()) return;
  try { await FocusGuard.pauseGuard(); } catch {}
}

export async function resumeNativeFocusGuard(endAtMs: number): Promise<void> {
  if (!isNativePlatform()) return;
  try { await FocusGuard.resumeGuard({ endAtMs }); } catch {}
}

export async function stopNativeFocusGuard(): Promise<void> {
  if (!isNativePlatform()) return;
  try { await FocusGuard.stopGuard(); } catch {}
}

export async function consumeNativeGuardStats(): Promise<FocusGuardStats | null> {
  if (!isNativePlatform()) return null;
  try { return await FocusGuard.consumeGuardStats(); } catch { return null; }
}

let webWakeLock: { release?: () => Promise<void> } | null = null;

export async function setNativeKeepScreenOn(enabled: boolean): Promise<boolean> {
  if (isNativePlatform()) {
    try { return Boolean((await FocusGuard.setKeepScreenOn({ enabled })).ok); } catch { return false; }
  }
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    }).wakeLock;
    if (enabled && wl?.request) {
      webWakeLock = await wl.request('screen');
      return true;
    }
    if (!enabled && webWakeLock?.release) {
      await webWakeLock.release();
      webWakeLock = null;
      return true;
    }
  } catch {}
  return false;
}
