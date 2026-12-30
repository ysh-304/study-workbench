import { Check, Flame } from 'lucide-react';
import { getCurrentWeekDays } from '../../utils/dateStats';

interface WeeklyCheckinCardProps {
  todayKey: string;
  checkedDateKeys: Set<string>;
  streak: number;
  todayCheckedIn: boolean;
  onCheckin: () => void;
}

export function WeeklyCheckinCard({
  todayKey,
  checkedDateKeys,
  streak,
  todayCheckedIn,
  onCheckin,
}: WeeklyCheckinCardProps) {
  const weekDays = getCurrentWeekDays(todayKey);

  return (
    <section className="wb-card flex flex-col justify-between gap-3.5 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-txt">今日打卡</h2>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap tabular-nums">
          <Flame className="h-3 w-3" aria-hidden="true" />
          连续 {streak} 天
        </span>
      </div>

      <div className="grid grid-cols-7 gap-1" aria-label="本周打卡状态">
        {weekDays.map((slot) => {
          const checked = checkedDateKeys.has(slot.dateKey);
          return (
            <div key={slot.dateKey} className="flex flex-col items-center gap-1">
              <span
                aria-label={`周${slot.label}${checked ? '已打卡' : '未打卡'}`}
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] transition ${
                  checked
                    ? 'bg-accent text-white shadow-xs'
                    : slot.isToday
                      ? 'border-2 border-accent bg-accent-soft/60 text-accent'
                      : 'border border-border-subtle bg-elevated text-txt-muted'
                }`}
              >
                {checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />}
              </span>
              <span
                className={`text-[10px] leading-none ${
                  slot.isToday ? 'font-bold text-accent' : 'text-txt-muted'
                }`}
              >
                {slot.label}
              </span>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onCheckin}
        className="wb-btn wb-btn-primary h-9 w-full rounded-xl text-xs font-semibold"
      >
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{todayCheckedIn ? '已打卡 · 更新' : '立即打卡'}</span>
      </button>
    </section>
  );
}
