import { Capacitor, registerPlugin } from '@capacitor/core';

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
  startGuard(options: {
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
  }): Promise<{ ok: boolean }>;
  pauseGuard(): Promise<void>;
  resumeGuard(options: { endAtMs: number }): Promise<void>;
  stopGuard(): Promise<void>;
  consumeGuardStats(): Promise<FocusGuardStats>;
}

const FocusGuard = registerPlugin<FocusGuardNative>('FocusGuard');

export function validateCustomPin(pin: string): { ok: boolean; message?: string } {
  if (!/^\d{4,6}$/.test(pin)) {
    return { ok: false, message: '请输入 4 至 6 位纯数字密码' };
  }
  return { ok: true };
}

export function generateRandomPin(length = 6): string {
  const safeLen = Math.min(6, Math.max(4, Math.floor(length)));
  let out = '';
  for (let i = 0; i < safeLen; i++) {
    out += String(Math.floor(Math.random() * 10));
  }
  return out;
}

export function verifyLockPin(input: string, expected: string): boolean {
  const exp = expected.trim();
  if (!exp) return false;
  return input.trim() === exp;
}

export function normalizeLockMotto(raw: string | undefined, fallback: string, maxLen = 60): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function filterInstalledApps(
  apps: InstalledAppInfo[],
  query: string,
  category: 'user' | 'system' | 'all',
): InstalledAppInfo[] {
  const q = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (category === 'user' && app.isSystemApp) return false;
    if (category === 'system' && !app.isSystemApp) return false;
    if (!q) return true;
    return (
      app.appName.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q)
    );
  });
}

/** 结合单调时钟剩余毫秒数与本地计时计算展示秒数，防系统时间被调快伪造到点 */
export function computeMonotonicRemainingSec(
  targetDurationSec: number,
  elapsedMs: number,
  nativeRemainingMs: number | null,
): number {
  if (targetDurationSec <= 0) {
    return Math.max(0, Math.floor(elapsedMs / 1000));
  }
  if (nativeRemainingMs !== null && Number.isFinite(nativeRemainingMs)) {
    return Math.max(0, Math.ceil(nativeRemainingMs / 1000));
  }
  return Math.max(0, Math.ceil((targetDurationSec * 1000 - elapsedMs) / 1000));
}

/** 结算单次切屏是否超过宽限秒数 */
export function settleDistractionDuration(params: {
  leftAtMs: number;
  returnedAtMs: number;
  graceSec: number;
}): { counted: boolean; awayMs: number; distractionMs: number } {
  const awayMs = Math.max(0, params.returnedAtMs - params.leftAtMs);
  const graceMs = Math.max(0, params.graceSec) * 1000;
  if (awayMs <= graceMs) {
    return { counted: false, awayMs, distractionMs: 0 };
  }
  return { counted: true, awayMs, distractionMs: awayMs };
}

export async function checkFocusGuardPermissions(): Promise<FocusGuardPermissions> {
  if (!Capacitor.isNativePlatform()) {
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
  if (!Capacitor.isNativePlatform()) {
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
  if (!Capacitor.isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openOverlaySettings()).granted); } catch { return false; }
};

export const openFocusUsageAccessSettings = async () => {
  if (!Capacitor.isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openUsageAccessSettings()).granted); } catch { return false; }
};

export const openFocusBatteryOptimizationSettings = async () => {
  if (!Capacitor.isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openBatteryOptimizationSettings()).granted); } catch { return false; }
};

export const openFocusAccessibilitySettings = async () => {
  if (!Capacitor.isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openAccessibilitySettings()).granted); } catch { return false; }
};

export const openFocusAppDetailsSettings = async () => {
  if (!Capacitor.isNativePlatform()) return false;
  try { return Boolean((await FocusGuard.openAppDetailsSettings()).ok); } catch { return false; }
};

export async function listInstalledAndroidApps(): Promise<InstalledAppInfo[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const res = await FocusGuard.listInstalledApps();
    return Array.isArray(res?.apps) ? res.apps : [];
  } catch {
    return [];
  }
}

export async function launchNativeApp(packageName: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !packageName) return false;
  try {
    return Boolean((await FocusGuard.launchApp({ packageName })).ok);
  } catch {
    return false;
  }
}

export async function getNativeGuardRemainingMs(sessionId: string): Promise<number | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await FocusGuard.isGuardRunning();
    if (!res?.running || res.sessionId !== sessionId) return null;
    return typeof res.remainingMs === 'number' && res.remainingMs >= 0 ? res.remainingMs : null;
  } catch {
    return null;
  }
}

export async function startNativeFocusGuard(options: Parameters<FocusGuardNative['startGuard']>[0]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await FocusGuard.startGuard(options); } catch {}
}

export async function pauseNativeFocusGuard(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await FocusGuard.pauseGuard(); } catch {}
}

export async function resumeNativeFocusGuard(endAtMs: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await FocusGuard.resumeGuard({ endAtMs }); } catch {}
}

export async function stopNativeFocusGuard(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await FocusGuard.stopGuard(); } catch {}
}

export async function consumeNativeGuardStats(): Promise<FocusGuardStats | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return await FocusGuard.consumeGuardStats(); } catch { return null; }
}

let webWakeLock: { release?: () => Promise<void> } | null = null;

export async function setNativeKeepScreenOn(enabled: boolean): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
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
