import { useEffect, useState } from 'react';
import { ExternalLink, LockKeyhole } from 'lucide-react';
import type { ActiveFocusState } from '../../types/models';
import { formatTimerSeconds } from '../../utils/dateStats';
import { verifyLockPin } from '../../utils/focusGuard';
import { NumericPinPad, usePinCooldown } from '../../components/common/NumericPinPad';

interface WebLockOverlayProps {
  open: boolean;
  active: ActiveFocusState | null;
  displaySec: number;
  onReturn: () => void;
  onUnlocked: () => void;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

/** 浏览器预览态模拟 Android 原生全屏锁屏遮罩（Pad 居中最大 420px，含 3 次错误 15 秒冷却） */
export function WebLockOverlay({
  open,
  active,
  displaySec,
  onReturn,
  onUnlocked,
  onLaunchAllowedApp,
}: WebLockOverlayProps) {
  const [showPin, setShowPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState('');
  const cooldown = usePinCooldown(active?.sessionId ?? 'web_lock');

  useEffect(() => {
    if (open) {
      setShowPin(false);
      setPinInput('');
      setError('');
    }
  }, [open]);

  if (!open || !active) return null;

  const handleConfirmPin = () => {
    if (cooldown.isCoolingDown) {
      setError(`输错次数过多，请 ${cooldown.coolingSec} 秒后再试`);
      return;
    }
    if (!verifyLockPin(pinInput, active.activeLockPin)) {
      const res = cooldown.recordFailure();
      setPinInput('');
      setError(
        res.locked
          ? `输错次数过多，请 ${res.cooldownSec} 秒后再试`
          : `密码错误，剩余 ${res.leftTries} 次机会`,
      );
      return;
    }
    cooldown.resetFailures();
    onUnlocked();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-gradient-to-br from-[#0b1220] via-[#172554] to-[#0f172a] p-6 text-white"
      style={{
        paddingTop: 'max(1.5rem, var(--safe-top))',
        paddingBottom: 'max(1.5rem, var(--safe-bottom))',
      }}
    >
      <div className="w-full max-w-[420px] rounded-3xl border border-white/15 bg-white/5 p-6 text-center shadow-2xl backdrop-blur-xl">
        {!showPin ? (
          <div className="space-y-5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-sky-200">
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
              <span>模拟原生锁屏遮罩</span>
            </div>

            <div className="text-xl font-extrabold leading-relaxed">{active.lockMotto}</div>
            <div className="text-xs text-slate-300">{active.taskTitle}</div>

            <div className="text-5xl font-black tracking-tight tabular-nums sm:text-6xl">
              {formatTimerSeconds(displaySec)}
            </div>

            {active.allowedApps.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-semibold text-sky-200">允许使用的应用</div>
                <div className="flex flex-wrap justify-center gap-2">
                  {active.allowedApps.map((app) => (
                    <button
                      key={app.packageName}
                      type="button"
                      onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
                      className="inline-flex h-9 items-center gap-1 rounded-full border border-white/25 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20"
                    >
                      <span>{app.appName}</span>
                      <ExternalLink className="h-3 w-3 opacity-75" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={onReturn}
                className="wb-btn h-12 w-full bg-sky-500 text-white hover:bg-sky-400"
              >
                返回工作台继续专注
              </button>
              <button
                type="button"
                onClick={() => setShowPin(true)}
                className="wb-btn h-11 w-full border border-white/20 bg-white/10 text-slate-100 hover:bg-white/15"
              >
                输入密码提前解除
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">纯数字密码解锁</h2>
            {active.activeLockPinMode === 'random' && (
              <div className="text-xs text-sky-200">
                本次随机口令：<strong className="tracking-widest">{active.activeLockPin}</strong>
              </div>
            )}
            <NumericPinPad
              value={pinInput}
              dotCount={active.activeLockPin.length || 6}
              errorText={
                cooldown.isCoolingDown
                  ? `输错次数过多，请 ${cooldown.coolingSec} 秒后再试`
                  : error
              }
              disabled={cooldown.isCoolingDown}
              darkSurface
              onChange={(next) => {
                setPinInput(next);
                if (!cooldown.isCoolingDown) setError('');
              }}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowPin(false)}
                className="wb-btn h-11 border border-white/20 bg-white/10 text-white"
              >
                返回
              </button>
              <button
                type="button"
                disabled={cooldown.isCoolingDown}
                onClick={handleConfirmPin}
                className="wb-btn h-11 bg-sky-500 text-white hover:bg-sky-400"
              >
                确认解锁
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
