import type { ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Columns2,
  Eye,
  EyeOff,
  Maximize2,
  Rows2,
} from 'lucide-react';
import type { DashboardCardConfig } from '../../types/models';

interface BentoCardShellProps {
  config: DashboardCardConfig;
  title: string;
  editMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  headerExtra?: ReactNode;
  children: ReactNode;
  onMove: (dir: 'up' | 'down') => void;
  onToggleSpan: () => void;
  onToggleRows: () => void;
  onToggleVisible: () => void;
}

export function BentoCardShell({
  config,
  title,
  editMode,
  canMoveUp,
  canMoveDown,
  headerExtra,
  children,
  onMove,
  onToggleSpan,
  onToggleRows,
  onToggleVisible,
}: BentoCardShellProps) {
  const spanClass = config.span === 12 ? 'md:col-span-12' : 'md:col-span-6';
  const rowClass = config.rows === 2 ? 'md:row-span-2 min-h-[300px]' : 'min-h-[168px]';

  return (
    <section
      className={`bento-card-container wb-card flex flex-col p-4 md:p-5 transition ${spanClass} ${rowClass} ${
        editMode ? 'border-accent/60 ring-1 ring-accent/25' : ''
      } ${!config.visible ? 'opacity-55' : ''}`}
    >
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-txt">{title}</h2>
        {editMode ? (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() => onMove('up')}
              aria-label={`上移${title}`}
              className="wb-btn wb-btn-ghost h-7 w-7 p-0"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() => onMove('down')}
              aria-label={`下移${title}`}
              className="wb-btn wb-btn-ghost h-7 w-7 p-0"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onToggleSpan}
              title={config.span === 12 ? '改为半宽' : '改为全宽'}
              aria-label={config.span === 12 ? '切换半宽' : '切换全宽'}
              className="wb-btn wb-btn-outline h-7 px-2 text-xs"
            >
              {config.span === 12 ? (
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{config.span === 12 ? '全宽' : '半宽'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleRows}
              title={config.rows === 2 ? '改为标准高' : '改为双格高'}
              aria-label={config.rows === 2 ? '切换标准高度' : '切换双格高度'}
              className="wb-btn wb-btn-outline h-7 px-2 text-xs"
            >
              <Rows2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{config.rows === 2 ? '2格' : '1格'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleVisible}
              aria-label={config.visible ? `隐藏${title}` : `显示${title}`}
              className="wb-btn wb-btn-outline h-7 px-2 text-xs"
            >
              {config.visible ? (
                <Eye className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-txt-muted" aria-hidden="true" />
              )}
            </button>
          </div>
        ) : (
          headerExtra
        )}
      </div>

      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}
