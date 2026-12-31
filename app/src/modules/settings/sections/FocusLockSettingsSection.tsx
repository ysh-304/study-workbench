import { LockKeyhole } from 'lucide-react';
import type { AppSettings } from '../../../types/models';

interface FocusLockSettingsSectionProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onOpenPin: () => void;
  onOpenMotto: () => void;
  onOpenApps: () => void;
}

/** 专注时长、宽限期、锁屏口令与提示反馈设置区块 */
export function FocusLockSettingsSection({
  settings,
  onUpdate,
  onOpenPin,
  onOpenMotto,
  onOpenApps,
}: FocusLockSettingsSectionProps) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="flex shrink-0 items-center gap-2 text-sm font-bold text-txt">
        <LockKeyhole className="h-4 w-4 text-accent" aria-hidden="true" />
        <span>专注与锁机配置</span>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-3.5 overflow-y-auto pt-3">
      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <label className="space-y-1">
          <span className="text-txt-secondary">默认番茄分钟</span>
          <input
            type="number"
            min={1}
            max={240}
            value={settings.pomodoroFocusMin}
            onChange={(e) =>
              onUpdate({
                pomodoroFocusMin: Math.min(240, Math.max(1, Number(e.target.value) || 25)),
              })
            }
            className="wb-input tabular-nums"
          />
        </label>
        <label className="space-y-1">
          <span className="text-txt-secondary">每日目标分钟</span>
          <input
            type="number"
            min={10}
            max={600}
            value={settings.dailyGoalMin}
            onChange={(e) =>
              onUpdate({
                dailyGoalMin: Math.min(600, Math.max(10, Number(e.target.value) || 60)),
              })
            }
            className="wb-input tabular-nums"
          />
        </label>
        <label className="space-y-1">
          <span className="text-txt-secondary">切屏宽限秒数</span>
          <input
            type="number"
            min={5}
            max={60}
            value={settings.leaveGraceSec}
            onChange={(e) =>
              onUpdate({
                leaveGraceSec: Math.min(60, Math.max(5, Number(e.target.value) || 15)),
              })
            }
            className="wb-input tabular-nums"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onOpenPin} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
          {settings.focusLockPin ? '修改锁屏密码' : '设置锁屏密码'}
        </button>
        <button type="button" onClick={onOpenMotto} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
          编辑激励语
        </button>
        <button type="button" onClick={onOpenApps} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
          允许应用 · {settings.focusAllowedApps.length} 个
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border-subtle bg-elevated px-3 py-2.5">
          <span>结束提示音</span>
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(e) => onUpdate({ soundEnabled: e.target.checked })}
            className="h-4 w-4"
          />
        </label>
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border-subtle bg-elevated px-3 py-2.5">
          <span>震动反馈</span>
          <input
            type="checkbox"
            checked={settings.vibrateEnabled}
            onChange={(e) => onUpdate({ vibrateEnabled: e.target.checked })}
            className="h-4 w-4"
          />
        </label>
      </div>
      </div>
    </section>
  );
}
