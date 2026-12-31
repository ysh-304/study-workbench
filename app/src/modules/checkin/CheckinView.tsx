import { useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, Flame } from 'lucide-react';
import { useStudyData, useToastActions } from '../../context/WorkbenchContext';
import type { CheckinMood } from '../../types/models';
import {
  computeCheckinStreak,
  computeFocusStats,
  formatDurationChinese,
  getLocalDateKey,
} from '../../utils/dateStats';
import { EditableCardGrid } from '../../components/common/EditableCardGrid';
import { YearlyHeatmap } from './YearlyHeatmap';

const MOOD_OPTIONS: Array<{ id: CheckinMood; label: string }> = [
  { id: 'focused', label: '专注' },
  { id: 'calm', label: '平稳' },
  { id: 'happy', label: '充实' },
  { id: 'tired', label: '疲惫' },
];

export function CheckinView() {
  const { checkins, sessions, tasks, saveCheckin } = useStudyData();
  const { pushToast } = useToastActions();
  const todayKey = getLocalDateKey();
  const existingToday = checkins.find((c) => c.dateKey === todayKey);

  const [mood, setMood] = useState<CheckinMood>(existingToday?.mood ?? 'focused');
  const [reflection, setReflection] = useState(existingToday?.reflection ?? '');

  const streak = useMemo(() => computeCheckinStreak(checkins, todayKey), [checkins, todayKey]);
  const focusStats = useMemo(() => computeFocusStats(sessions, todayKey), [sessions, todayKey]);
  const doneTodayTasks = tasks.filter(
    (t) => t.completed && (t.dateKey === todayKey || t.repeatDaily),
  ).length;

  const handleSave = async () => {
    const now = Date.now();
    await saveCheckin({
      dateKey: todayKey,
      mood,
      reflection: reflection.trim() || `完成 ${Math.round(focusStats.todayEffectiveSec / 60)} 分钟专注`,
      createdAt: existingToday?.createdAt ?? now,
      updatedAt: now,
    });
    pushToast(existingToday ? '已更新今日打卡' : '今日打卡成功', 'success');
  };

  return (
    <EditableCardGrid
      pageId="checkin"
      items={[
        {
          id: 'checkin:today',
          title: '今日打卡',
          render: () => (
            <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
              <div className="flex shrink-0 items-center justify-between">
                <h2 className="text-sm font-bold text-txt">今日打卡</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  连续 {streak} 天
                </span>
              </div>

              <div className="wb-scroller min-h-0 flex-1 space-y-4 overflow-y-auto py-3">
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-2xl bg-elevated p-3">
                    <div className="flex items-center gap-1 text-txt-muted">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      今日专注
                    </div>
                    <div className="mt-1 text-base font-bold text-txt tabular-nums">
                      {formatDurationChinese(focusStats.todayEffectiveSec)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-elevated p-3">
                    <div className="flex items-center gap-1 text-txt-muted">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      已完成待办
                    </div>
                    <div className="mt-1 text-base font-bold text-txt tabular-nums">
                      {doneTodayTasks} 项
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-txt-secondary">状态</div>
                  <div className="grid grid-cols-4 gap-2">
                    {MOOD_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMood(opt.id)}
                        className={`rounded-xl border py-2 text-xs font-semibold transition ${
                          mood === opt.id
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-border-subtle bg-elevated text-txt-secondary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder="记录今天的学习收获…"
                  className="wb-input resize-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleSave()}
                className="wb-btn wb-btn-primary h-11 w-full shrink-0"
              >
                <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                <span>{existingToday ? '更新今日记录' : '完成今日打卡'}</span>
              </button>
            </section>
          ),
        },
        {
          id: 'checkin:history',
          title: '学习热力图与近期记录',
          render: () => (
            <section className="wb-card flex h-full min-h-0 flex-col gap-3 overflow-hidden p-4 md:p-5">
              <div className="shrink-0 space-y-3">
                <h2 className="text-sm font-bold text-txt">学习热力图</h2>
                <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={36} />
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden border-t border-border-subtle pt-3">
                <div className="shrink-0 text-xs font-bold text-txt-secondary">近期记录</div>
                <div className="wb-scroller min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                  {checkins.length === 0 ? (
                    <div className="py-6 text-center text-xs text-txt-muted">暂无打卡记录</div>
                  ) : (
                    checkins.slice(0, 14).map((item) => {
                      const moodLabel = MOOD_OPTIONS.find((m) => m.id === item.mood)?.label ?? '专注';
                      return (
                        <div
                          key={item.dateKey}
                          className="flex items-center justify-between gap-3 rounded-xl bg-elevated/60 px-3 py-2 text-xs"
                        >
                          <span className="shrink-0 font-semibold text-txt tabular-nums">
                            {item.dateKey}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-txt-secondary">
                            {item.reflection}
                          </span>
                          <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent">
                            {moodLabel}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </section>
          ),
        },
      ]}
    />
  );
}
