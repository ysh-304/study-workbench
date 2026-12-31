import type { InstalledAppInfo } from '../native/focusGuardBridge';

export type {
  FocusGuardPermissions,
  FocusGuardStats,
  InstalledAppInfo,
} from '../native/focusGuardBridge';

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
