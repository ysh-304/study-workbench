import { useEffect, useMemo, useRef, useState } from 'react';
import type { CheckinRecord, FocusSession } from '../../types/models';
import { buildHeatmapMatrix, getLocalDateKey } from '../../utils/dateStats';

interface YearlyHeatmapProps {
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  weeks?: number;
  compact?: boolean;
  showMonthLabels?: boolean;
}

const LEVEL_COLORS = [
  'var(--heatmap-0)',
  'var(--heatmap-1)',
  'var(--heatmap-2)',
  'var(--heatmap-3)',
  'var(--heatmap-4)',
];

export function YearlyHeatmap({
  sessions,
  checkins,
  weeks = 26,
  compact = false,
  showMonthLabels = true,
}: YearlyHeatmapProps) {
  const todayKey = getLocalDateKey();
  const matrix = useMemo(
    () => buildHeatmapMatrix(sessions, checkins, weeks, todayKey),
    [checkins, sessions, todayKey, weeks],
  );
  const [selectedKey, setSelectedKey] = useState<string>(todayKey);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [weeks]);

  const monthLabels = useMemo(() => {
    const labels: Array<string | null> = [];
    let prevMonth = '';
    for (let w = 0; w < matrix.length; w++) {
      const firstKey = matrix[w]?.[0]?.dateKey ?? '';
      const month = firstKey.slice(5, 7);
      if (month && month !== prevMonth && w < matrix.length - 1) {
        labels.push(`${Number(month)}月`);
        prevMonth = month;
      } else {
        labels.push(null);
      }
    }
    return labels;
  }, [matrix]);

  const selectedCell = useMemo(() => {
    for (const col of matrix) {
      for (const cell of col) {
        if (cell.dateKey === selectedKey) return cell;
      }
    }
    return matrix[matrix.length - 1]?.[6] ?? null;
  }, [matrix, selectedKey]);

  const cellSize = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';

  return (
    <div className="space-y-2.5">
      <div
        ref={scrollerRef}
        role="region"
        aria-label="学习活跃热力图"
        tabIndex={0}
        className="wb-scroller overflow-x-auto p-1 -m-1"
      >
        <div className="inline-flex gap-1">
          {matrix.map((col, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1">
              {showMonthLabels && (
                <div className="h-4 overflow-visible whitespace-nowrap text-[11px] font-medium leading-4 text-txt-muted">
                  {monthLabels[wIdx] ?? ''}
                </div>
              )}
              {col.map((cell) => {
                const isSelected = cell.dateKey === selectedCell?.dateKey;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedKey(cell.dateKey)}
                    aria-label={`${cell.dateKey} 专注 ${cell.minutes} 分钟`}
                    title={`${cell.dateKey} · ${cell.minutes} 分钟`}
                    className={`${cellSize} rounded-[3.5px] transition hover:scale-110 ${
                      isSelected ? 'ring-2 ring-accent ring-offset-1 ring-offset-card' : ''
                    }`}
                    style={{ backgroundColor: LEVEL_COLORS[cell.level] }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-txt-muted">
        <span className="tabular-nums">
          {selectedCell
            ? `${selectedCell.dateKey} · ${selectedCell.minutes} 分钟${selectedCell.checkedIn ? ' · 已打卡' : ''}`
            : '点按方格查看单日记录'}
        </span>
        <div className="flex items-center gap-1">
          <span>少</span>
          {LEVEL_COLORS.map((c, idx) => (
            <span
              key={idx}
              className="h-2.5 w-2.5 rounded-[2.5px]"
              style={{ backgroundColor: c }}
            />
          ))}
          <span>多</span>
        </div>
      </div>
    </div>
  );
}
