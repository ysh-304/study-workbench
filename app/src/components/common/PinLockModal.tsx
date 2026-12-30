import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { validateCustomPin, verifyLockPin } from '../../utils/focusGuard';
import { ModalDialog } from './ModalDialog';
import { NumericPinPad, usePinCooldown } from './NumericPinPad';

interface PinLockModalProps {
  open: boolean;
  mode: 'setup' | 'verify';
  expectedPin?: string;
  pinMode?: 'custom' | 'random';
  lockMotto?: string;
  actionLabel?: string;
  cooldownKey?: string;
  onClose: () => void;
  onSuccess: (pin: string) => void;
}

export function PinLockModal({
  open,
  mode,
  expectedPin = '',
  pinMode = 'custom',
  lockMotto,
  actionLabel = '继续操作',
  cooldownKey = 'focus_pin',
  onClose,
  onSuccess,
}: PinLockModalProps) {
  const [step, setStep] = useState<'first' | 'confirm'>('first');
  const [firstPin, setFirstPin] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const cooldown = usePinCooldown(cooldownKey);

  useEffect(() => {
    if (open) {
      setStep('first');
      setFirstPin('');
      setInput('');
      setError('');
    }
  }, [open, mode]);

  const handleConfirm = () => {
    if (mode === 'setup') {
      const check = validateCustomPin(input);
      if (!check.ok) {
        setError(check.message ?? '请输入 4 至 6 位纯数字密码');
        return;
      }
      if (step === 'first') {
        setFirstPin(input);
        setInput('');
        setStep('confirm');
        return;
      }
      if (input !== firstPin) {
        setError('两次输入的密码不一致，请重新设置');
        setStep('first');
        setFirstPin('');
        setInput('');
        return;
      }
      onSuccess(input);
      return;
    }

    if (cooldown.isCoolingDown) {
      setError(`输错次数过多，请 ${cooldown.coolingSec} 秒后再试`);
      return;
    }
    if (!verifyLockPin(input, expectedPin)) {
      const res = cooldown.recordFailure();
      setInput('');
      setError(
        res.locked
          ? `输错次数过多，请 ${res.cooldownSec} 秒后再试`
          : `密码错误，剩余 ${res.leftTries} 次机会`,
      );
      return;
    }
    cooldown.resetFailures();
    onSuccess(input);
  };

  const title =
    mode === 'setup'
      ? step === 'first'
        ? '设置专注锁屏密码'
        : '再次输入确认密码'
      : '输入纯数字密码验证';

  const displayError =
    mode === 'verify' && cooldown.isCoolingDown
      ? `输错次数过多，请 ${cooldown.coolingSec} 秒后再试`
      : error;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={title}
      maxWidthClass="max-w-sm"
      dismissible={mode === 'setup'}
    >
      <div className="space-y-4">
        {mode === 'verify' && (
          <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 px-4 py-3 text-center text-white">
            <div className="text-sm font-bold leading-relaxed">
              {(lockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO}
            </div>
          </div>
        )}

        <div className="flex items-start gap-2.5 rounded-2xl border border-border-subtle bg-elevated p-3 text-xs leading-relaxed text-txt-secondary">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <div>
            {mode === 'setup' ? (
              <span>请输入 4 至 6 位纯数字，强制锁机期间仅支持此密码提前解锁。</span>
            ) : pinMode === 'random' && expectedPin ? (
              <span>
                执行「{actionLabel}」请输入随机口令：
                <strong className="ml-1 tracking-widest text-txt">{expectedPin}</strong>
              </span>
            ) : (
              <span>执行「{actionLabel}」请输入预设纯数字密码。</span>
            )}
          </div>
        </div>

        <NumericPinPad
          value={input}
          dotCount={mode === 'verify' && expectedPin ? expectedPin.length : 6}
          errorText={displayError}
          disabled={mode === 'verify' && cooldown.isCoolingDown}
          onChange={(next) => {
            setInput(next);
            if (!cooldown.isCoolingDown) setError('');
          }}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="wb-btn wb-btn-outline h-11"
          >
            取消
          </button>
          <button
            type="button"
            disabled={mode === 'verify' && cooldown.isCoolingDown}
            onClick={handleConfirm}
            className="wb-btn wb-btn-primary h-11"
          >
            {mode === 'setup' ? (step === 'first' ? '下一步' : '确认密码') : '确认解锁'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
