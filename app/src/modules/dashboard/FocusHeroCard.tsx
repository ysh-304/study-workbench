import { LockKeyhole, Maximize2, Pause, Play, ShieldCheck, Sprout } from 'lucide-react';
import { useFocusClock, useFocusState } from '../../context/FocusContext';
import { useWorkbench } from '../../context/WorkbenchContext';
import { formatTimerSeconds } from '../../utils/dateStats';

const QUICK_MINUTES = [25, 45, 60] as const;

export function FocusHeroCard() {
  const { active, isForceLockActive } = useFocusState();
  const { displaySec } = useFocusClock();
  const { settings, updateSettings, setActiveModule, setIsImmersive } = useWorkbench();

  const isLocked = Boolean(active?.forceLock || isForceLockActive);
  const badgeLabel = isLocked
    ? '强制锁机中'
    : settings.forceLockDefault
      ? `已预设锁机 · 宽限 ${settings.leaveGraceSec} 秒`
      : settings.strictModeDefault
        ? `严格专注 · 宽限 ${settings.leaveGraceSec} 秒`
        : `常规模式 · 宽限 ${settings.leaveGraceSec} 秒`;

  const totalSec = active
    ? Math.max(1, active.targetDurationSec)
    : Math.max(1, settings.pomodoroFocusMin * 60);
  const progress = active
    ? Math.min(1, Math.max(0, 1 - displaySec / totalSec))
    : 0.72;
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <section
      className="relative flex h-full min-h-[268px] flex-col justify-between overflow-hidden rounded-[20px] p-5 text-white shadow-lg"
      style={{
        background: 'linear-gradient(135deg, #0F1D4A 0%, #162863 52%, #1E3378 100%)',
        boxShadow: '0 10px 28px -10px rgba(15, 29, 74, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
      }}
    >
      {/* 柔和内发光装饰层 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-14 -top-14 h-56 w-56 rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(255, 196, 77, 0.22) 0%, rgba(255, 159, 28, 0) 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-12 h-48 w-48 rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(96, 165, 250, 0.16) 0%, rgba(30, 51, 120, 0) 70%)',
        }}
      />

      {/* 顶部标题与状态胶囊 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-wide text-white/95">专注与锁机速启</h2>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/18 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-sm">
          {isLocked || settings.forceLockDefault ? (
            <LockKeyhole className="h-3 w-3 text-amber-300" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3 w-3 text-sky-300" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">{badgeLabel}</span>
        </span>
      </div>

      {/* 中部大字倒计时与发光金环 */}
      <div className="relative z-10 my-4 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-4xl font-bold tracking-tight text-white tabular-nums xl:text-[52px] xl:leading-none">
            {active ? formatTimerSeconds(displaySec) : `${settings.pomodoroFocusMin}:00`}
          </div>
          <div className="mt-2 truncate text-xs text-blue-100/80">
            {active
              ? `正在进行：${active.taskTitle}`
              : `已选允许应用 ${settings.focusAllowedApps.length} 个`}
          </div>

          <div className="mt-3.5 flex items-center gap-1.5 whitespace-nowrap">
            {QUICK_MINUTES.map((mins) => {
              const selected = !active && settings.pomodoroFocusMin === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  disabled={Boolean(active)}
                  onClick={() => void updateSettings({ pomodoroFocusMin: mins })}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition xl:px-3 xl:text-xs ${
                    selected
                      ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-300/60'
                      : 'border border-white/18 bg-white/10 text-white/85 hover:bg-white/18'
                  } disabled:opacity-50`}
                >
                  {mins}分钟
                </button>
              );
            })}
          </div>
        </div>

        {/* 右侧发光暖琥珀金圆环 */}
        <div className="relative hidden h-[104px] w-[104px] shrink-0 items-center justify-center sm:flex xl:h-[124px] xl:w-[124px]">
          <div
            aria-hidden="true"
            className="absolute inset-2 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(255, 191, 56, 0.34) 0%, rgba(255, 159, 28, 0.08) 52%, transparent 74%)',
            }}
          />
          <svg
            viewBox="0 0 120 120"
            className="h-full w-full -rotate-90 drop-shadow-[0_0_12px_rgba(255,180,48,0.5)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="swbGoldRing" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FF9F1C" />
                <stop offset="100%" stopColor="#FFE066" />
              </linearGradient>
            </defs>
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="rgba(255, 255, 255, 0.14)"
              strokeWidth="7"
            />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="url(#swbGoldRing)"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-300"
            />
          </svg>
          <div className="absolute flex h-11 w-11 items-center justify-center rounded-full bg-amber-300/18 text-amber-200 ring-1 ring-amber-200/35">
            <Sprout className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* 底部操作按钮 */}
      <div className="relative z-10 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setActiveModule('focus')}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold text-slate-950 shadow-md transition hover:brightness-105 active:scale-[0.98]"
          style={{
            background: 'linear-gradient(135deg, #FF9F1C 0%, #FFD447 100%)',
          }}
        >
          {active?.isRunning ? (
            <>
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>查看计时</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>进入自习室</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveModule('focus');
            setIsImmersive(true);
          }}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/18 active:scale-[0.98]"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>沉浸模式</span>
        </button>
      </div>
    </section>
  );
}
