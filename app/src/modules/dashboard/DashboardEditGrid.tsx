import type { ReactNode } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import {
  DASHBOARD_CARD_LABELS,
  moveDashboardCard,
  updateDashboardCard,
} from '../../core/moduleRegistry';
import { DEFAULT_DASHBOARD_CARDS } from '../../db/defaults';
import type {
  CheckinRecord,
  DashboardCardConfig,
  DashboardCardId,
  FocusSession,
} from '../../types/models';
import { formatDurationChinese } from '../../utils/dateStats';
import { YearlyHeatmap } from '../checkin/YearlyHeatmap';
import { BentoCardShell } from './BentoCardShell';
import { FocusHeroCard } from './FocusHeroCard';

interface DashboardEditGridProps {
  normalizedCards: DashboardCardConfig[];
  editableCards: DashboardCardConfig[];
  showKpi: boolean;
  streak: number;
  todayEffectiveSec: number;
  dailyGoalMin: number;
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  todosNode: ReactNode;
  notesNode: ReactNode;
  onUpdateCards: (cards: DashboardCardConfig[]) => void;
  onToggleKpi: () => void;
  onExitEdit: () => void;
}

/** 首页自定义布局编辑态 12 列 Bento 网格 */
export function DashboardEditGrid({
  normalizedCards,
  editableCards,
  showKpi,
  streak,
  todayEffectiveSec,
  dailyGoalMin,
  sessions,
  checkins,
  todosNode,
  notesNode,
  onUpdateCards,
  onToggleKpi,
  onExitEdit,
}: DashboardEditGridProps) {
  const renderEditCardBody = (id: DashboardCardId) => {
    if (id === 'builtin:focus') return <FocusHeroCard />;
    if (id === 'builtin:checkin') {
      return (
        <div className="text-xs text-txt-secondary tabular-nums">
          连续 {streak} 天 · 今日已专注 {formatDurationChinese(todayEffectiveSec)} / 目标{' '}
          {dailyGoalMin} 分钟
        </div>
      );
    }
    if (id === 'builtin:todos') return todosNode;
    if (id === 'builtin:notes') return notesNode;
    return <YearlyHeatmap sessions={sessions} checkins={checkins} weeks={26} compact />;
  };

  return (
    <div className="space-y-4">
      <div className="wb-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span className="text-xs font-medium text-txt-secondary">
          自定义模式：可调整卡片顺序、宽度、高度与显隐
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleKpi}
            className="wb-btn wb-btn-outline h-8 px-3 text-xs"
          >
            {showKpi ? '隐藏指标卡' : '显示指标卡'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateCards(DEFAULT_DASHBOARD_CARDS.map((card) => ({ ...card })))}
            className="wb-btn wb-btn-outline h-8 px-3 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>恢复默认</span>
          </button>
          <button
            type="button"
            onClick={onExitEdit}
            className="wb-btn wb-btn-primary h-8 px-3 text-xs"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>完成布局</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {editableCards.map((card, idx) => (
          <BentoCardShell
            key={card.id}
            config={card}
            title={DASHBOARD_CARD_LABELS[card.id]}
            editMode
            canMoveUp={idx > 0}
            canMoveDown={idx < editableCards.length - 1}
            onMove={(dir) => onUpdateCards(moveDashboardCard(normalizedCards, card.id, dir))}
            onToggleSpan={() =>
              onUpdateCards(
                updateDashboardCard(normalizedCards, card.id, {
                  span: card.span === 12 ? 6 : 12,
                }),
              )
            }
            onToggleRows={() =>
              onUpdateCards(
                updateDashboardCard(normalizedCards, card.id, {
                  rows: card.rows === 2 ? 1 : 2,
                }),
              )
            }
            onToggleVisible={() =>
              onUpdateCards(
                updateDashboardCard(normalizedCards, card.id, {
                  visible: !card.visible,
                }),
              )
            }
          >
            {renderEditCardBody(card.id)}
          </BentoCardShell>
        ))}
      </div>
    </div>
  );
}
