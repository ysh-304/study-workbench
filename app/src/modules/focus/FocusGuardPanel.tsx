import { BellRing, Grid2x2Check, LockKeyhole, Quote, ShieldAlert } from 'lucide-react';
import type { FocusGuardPermissions } from '../../native/focusGuardBridge';
import { isNativePlatform } from '../../native/platform';
import type { ActiveFocusState, AppSettings, FocusMode } from '../../types/models';

const GRACE_PRESETS = [5, 10, 15, 30, 60];

interface FocusGuardPanelProps {
  glassCardClass: string;
  active: ActiveFocusState | null;
  mode: FocusMode;
  settings: AppSettings;
  strictMode: boolean;
  forceLock: boolean;
  lockMotto: string;
  perms: FocusGuardPermissions;
  onToggleStrictMode: (checked: boolean) => void;
  onSelectGraceSec: (sec: number) => void;
  onToggleForceLock: (checked: boolean) => void;
  onTogglePinMode: () => void;
  onOpenPinSetup: () => void;
  onOpenMottoModal: () => void;
  onOpenAppsModal: () => void;
  onRequestNotification: () => Promise<boolean>;
  onRequestOverlay: () => Promise<boolean>;
  onRequestUsageAccess: () => Promise<boolean>;
  onRequestBatteryUnrestricted: () => Promise<boolean>;
  onRequestAccessibility: () => Promise<boolean>;
}

/** 专注工作室右栏：严格专注、强制锁机、激励语、白名单与 Android 守护权限 */
export function FocusGuardPanel({
  glassCardClass,
  active,
  mode,
  settings,
  strictMode,
  forceLock,
  lockMotto,
  perms,
  onToggleStrictMode,
  onSelectGraceSec,
  onToggleForceLock,
  onTogglePinMode,
  onOpenPinSetup,
  onOpenMottoModal,
  onOpenAppsModal,
  onRequestNotification,
  onRequestOverlay,
  onRequestUsageAccess,
  onRequestBatteryUnrestricted,
  onRequestAccessibility,
}: FocusGuardPanelProps) {
  return (
    <section className={`${glassCardClass} flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5`}>
      <h2 className="shrink-0 text-sm font-bold text-txt">守护与自定义细节</h2>

      <div className="wb-scroller min-h-0 flex-1 space-y-4 overflow-y-auto pt-3">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-elevated px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            <div>
              <div className="text-xs font-bold text-txt">严格专注</div>
              <div className="text-[11px] text-txt-muted tabular-nums">
                切屏宽限 {settings.leaveGraceSec} 秒
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            aria-label="开关严格专注"
            checked={active ? active.strictMode : strictMode}
            disabled={Boolean(active)}
            onChange={(e) => onToggleStrictMode(e.target.checked)}
            className="h-5 w-5"
          />
        </div>

        {(active ? active.strictMode : strictMode) && !active && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="text-[11px] text-txt-muted">宽限秒数</span>
            {GRACE_PRESETS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onSelectGraceSec(sec)}
                className={`rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition ${
                  settings.leaveGraceSec === sec
                    ? 'bg-accent text-white'
                    : 'bg-elevated text-txt-secondary hover:bg-hover hover:text-txt'
                }`}
              >
                {sec} 秒
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-elevated px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <LockKeyhole className="h-4.5 w-4.5 text-violet-600 dark:text-violet-300" aria-hidden="true" />
            <div>
              <div className="text-xs font-bold text-txt">强制锁机</div>
              <div className="text-[11px] text-txt-muted">
                {settings.focusLockPinMode === 'random'
                  ? '每次随机 6 位口令'
                  : settings.focusLockPin
                    ? '自定义数字密码'
                    : '尚未设置密码'}
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            aria-label="开关强制锁机"
            checked={active ? active.forceLock : forceLock}
            disabled={Boolean(active) || mode === 'stopwatch'}
            onChange={(e) => onToggleForceLock(e.target.checked)}
            className="h-5 w-5"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onTogglePinMode}
            className="wb-btn wb-btn-outline h-9 px-2 text-xs"
          >
            {settings.focusLockPinMode === 'random' ? '切回自定义密码' : '切换随机口令'}
          </button>
          <button
            type="button"
            onClick={onOpenPinSetup}
            className="wb-btn h-9 border border-violet-500/35 bg-violet-500/12 px-2 text-xs text-violet-700 hover:bg-violet-500/20 dark:border-violet-400/40 dark:bg-violet-500/25 dark:text-violet-100 dark:hover:bg-violet-500/35"
          >
            {settings.focusLockPin ? '修改锁屏密码' : '设置锁屏密码'}
          </button>
        </div>
      </div>

      <div className="space-y-2 border-t border-border-subtle pt-3">
        <button
          type="button"
          onClick={onOpenMottoModal}
          className="flex w-full items-center justify-between gap-2 rounded-2xl bg-elevated px-3.5 py-2.5 text-left transition hover:bg-hover"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
              <Quote className="h-3.5 w-3.5" aria-hidden="true" />
              <span>锁屏激励语</span>
            </div>
            <div className="mt-0.5 truncate text-xs text-txt-secondary">{lockMotto}</div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-accent">编辑</span>
        </button>

        <button
          type="button"
          onClick={onOpenAppsModal}
          className="flex w-full items-center justify-between gap-2 rounded-2xl bg-elevated px-3.5 py-2.5 text-left transition hover:bg-hover"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
              <Grid2x2Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>允许应用 · {settings.focusAllowedApps.length} 个</span>
            </div>
            <div className="mt-0.5 truncate text-xs text-txt-secondary">
              {settings.focusAllowedApps.length > 0
                ? settings.focusAllowedApps.map((a) => a.appName).join('、')
                : '未配置白名单'}
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-violet-700 dark:text-violet-300">管理</span>
        </button>
      </div>

      {isNativePlatform() && (
        <div className="space-y-2 border-t border-border-subtle pt-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>安卓守护权限</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            {[
              { label: '通知预警', ok: perms.notificationGranted, fn: onRequestNotification },
              { label: '悬浮窗锁屏', ok: perms.overlayGranted, fn: onRequestOverlay },
              { label: '应用识别', ok: perms.usageStatsGranted, fn: onRequestUsageAccess },
              { label: '省电无限制', ok: perms.batteryUnrestricted, fn: onRequestBatteryUnrestricted },
              { label: '无障碍极速守护', ok: perms.accessibilityGranted, fn: onRequestAccessibility },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => void item.fn()}
                className={`rounded-xl border px-2.5 py-2 text-left font-medium transition ${
                  item.ok
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100'
                    : 'border-amber-500/35 bg-amber-500/12 text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-100'
                }`}
              >
                {item.ok ? `✓ ${item.label}` : item.label}
              </button>
            ))}
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
