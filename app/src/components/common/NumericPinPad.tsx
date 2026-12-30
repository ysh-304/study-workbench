import { useCallback, useEffect, useState } from 'react';
import { Delete } from 'lucide-react';
import { triggerHaptic } from '../../core/ambientAudio';

const MAX_PIN_FAILS = 3;
const PIN_COOLDOWN_MS = 15_000;

interface CooldownState {
  fails: number;
  untilMs: number;
}

function readCooldown(key: string): CooldownState {
  try {
    const raw = sessionStorage.getItem(`swb_pin_cd_${key}`);
    if (!raw) return { fails: 0, untilMs: 0 };
    const parsed = JSON.parse(raw) as Partial<CooldownState>;
    return {
      fails: typeof parsed.fails === 'number' ? parsed.fails : 0,
      untilMs: typeof parsed.untilMs === 'number' ? parsed.untilMs : 0,
    };
  } catch {
    return { fails: 0, untilMs: 0 };
  }
}

function writeCooldown(key: string, state: CooldownState): void {
  try {
    if (state.fails === 0 && state.untilMs === 0) {
      sessionStorage.removeItem(`swb_pin_cd_${key}`);
    } else {
      sessionStorage.setItem(`swb_pin_cd_${key}`, JSON.stringify(state));
    }
  } catch {}
}

export function usePinCooldown(cooldownKey: string) {
  const [state, setState] = useState<CooldownState>(() => readCooldown(cooldownKey));
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setState(readCooldown(cooldownKey));
    setNowMs(Date.now());
  }, [cooldownKey]);

  const remainMs = Math.max(0, state.untilMs - nowMs);
  const isCoolingDown = remainMs > 0;
  const coolingSec = isCoolingDown ? Math.ceil(remainMs / 1000) : 0;

  useEffect(() => {
    if (!isCoolingDown) {
      if (state.untilMs > 0) {
        const cleared = { fails: 0, untilMs: 0 };
        setState(cleared);
        writeCooldown(cooldownKey, cleared);
      }
      return;
    }
    const id = window.setInterval(() => setNowMs(Date.now()), 300);
    return () => window.clearInterval(id);
  }, [cooldownKey, isCoolingDown, state.untilMs]);

  const recordFailure = useCallback(() => {
    const current = readCooldown(cooldownKey);
    const now = Date.now();
    if (current.untilMs > now) {
      setState(current);
      setNowMs(now);
      return { locked: true, leftTries: 0, cooldownSec: Math.ceil((current.untilMs - now) / 1000) };
    }
    const nextFails = current.fails + 1;
    if (nextFails >= MAX_PIN_FAILS) {
      const next = { fails: nextFails, untilMs: now + PIN_COOLDOWN_MS };
      setState(next);
      setNowMs(now);
      writeCooldown(cooldownKey, next);
      triggerHaptic(true, [120, 60, 120]);
      return { locked: true, leftTries: 0, cooldownSec: 15 };
    }
    const next = { fails: nextFails, untilMs: 0 };
    setState(next);
    writeCooldown(cooldownKey, next);
    triggerHaptic(true, 100);
    return { locked: false, leftTries: MAX_PIN_FAILS - nextFails, cooldownSec: 0 };
  }, [cooldownKey]);

  const resetFailures = useCallback(() => {
    const cleared = { fails: 0, untilMs: 0 };
    setState(cleared);
    writeCooldown(cooldownKey, cleared);
  }, [cooldownKey]);

  return { coolingSec, isCoolingDown, recordFailure, resetFailures };
}

interface NumericPinPadProps {
  value: string;
  dotCount: number;
  errorText: string;
  disabled?: boolean;
  darkSurface?: boolean;
  onChange: (next: string) => void;
}

export function NumericPinPad({
  value,
  dotCount,
  errorText,
  disabled = false,
  darkSurface = false,
  onChange,
}: NumericPinPadProps) {
  const safeDots = Math.max(4, Math.min(6, dotCount));
  const append = (d: string) => {
    if (disabled || value.length >= 6) return;
    onChange(value + d);
  };

  const keyClass = darkSurface
    ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
    : 'border-border-subtle bg-elevated text-txt hover:bg-hover';

  const fnKeyClass = darkSurface
    ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
    : 'border-border-subtle bg-card text-txt-secondary hover:bg-hover';

  return (
    <div className="space-y-3">
      <div
        className={`flex h-14 items-center justify-center gap-3 rounded-2xl px-4 ${
          darkSurface ? 'bg-white/10' : 'bg-elevated'
        }`}
      >
        {Array.from({ length: safeDots }).map((_, idx) => (
          <span
            key={idx}
            className={`h-3.5 w-3.5 rounded-full transition ${
              idx < value.length
                ? darkSurface
                  ? 'scale-110 bg-sky-300'
                  : 'scale-110 bg-accent'
                : darkSurface
                  ? 'border-2 border-white/40'
                  : 'border-2 border-border-strong'
            }`}
          />
        ))}
      </div>

      <div
        className={`min-h-[20px] text-center text-xs font-medium ${
          darkSurface ? 'text-rose-300' : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {errorText}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            disabled={disabled}
            onClick={() => append(d)}
            className={`flex h-13 items-center justify-center rounded-2xl border text-xl font-bold transition active:scale-95 disabled:opacity-45 ${keyClass}`}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('')}
          className={`flex h-13 items-center justify-center rounded-2xl border text-xs font-semibold transition active:scale-95 disabled:opacity-45 ${fnKeyClass}`}
        >
          清空
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => append('0')}
          className={`flex h-13 items-center justify-center rounded-2xl border text-xl font-bold transition active:scale-95 disabled:opacity-45 ${keyClass}`}
        >
          0
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(value.slice(0, -1))}
          aria-label="退格"
          className={`flex h-13 items-center justify-center rounded-2xl border transition active:scale-95 disabled:opacity-45 ${fnKeyClass}`}
        >
          <Delete className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
