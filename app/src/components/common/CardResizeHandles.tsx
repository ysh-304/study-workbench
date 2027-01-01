import type { PointerEvent as ReactPointerEvent } from 'react';
import type { ResizeEdge } from '../../core/freeLayoutEngine';

interface CardResizeHandlesProps {
  cardId: string;
  title: string;
  isSelected: boolean;
  onResizePointerDown: (
    e: ReactPointerEvent<HTMLButtonElement>,
    cardId: string,
    edge: ResizeEdge,
  ) => void;
}

const EDGE_DEFS: Array<{ edge: ResizeEdge; label: string; cls: string; dotCls?: string }> = [
  {
    edge: 'n',
    label: '顶部边',
    cls: '-top-2 left-4 right-4 h-4 cursor-ns-resize z-30',
    dotCls: 'h-1 w-7 rounded-full',
  },
  {
    edge: 's',
    label: '底部边',
    cls: '-bottom-2 left-4 right-4 h-4 cursor-ns-resize z-30',
    dotCls: 'h-1 w-7 rounded-full',
  },
  {
    edge: 'w',
    label: '左侧边',
    cls: '-left-2 top-4 bottom-4 w-4 cursor-ew-resize z-30',
    dotCls: 'h-7 w-1 rounded-full',
  },
  {
    edge: 'e',
    label: '右侧边',
    cls: '-right-2 top-4 bottom-4 w-4 cursor-ew-resize z-30',
    dotCls: 'h-7 w-1 rounded-full',
  },
];

const CORNER_DEFS: Array<{ edge: ResizeEdge; label: string; cls: string }> = [
  { edge: 'nw', label: '左上角', cls: '-left-2.5 -top-2.5 h-7 w-7 cursor-nwse-resize z-40' },
  { edge: 'ne', label: '右上角', cls: '-right-2.5 -top-2.5 h-7 w-7 cursor-nesw-resize z-40' },
  { edge: 'sw', label: '左下角', cls: '-bottom-2.5 -left-2.5 h-7 w-7 cursor-nesw-resize z-40' },
  { edge: 'se', label: '右下角', cls: '-bottom-2.5 -right-2.5 h-7 w-7 cursor-nwse-resize z-40' },
];

/**
 * 复刻 PecoFence 8 向边缘抓取缩放热区：
 * 编辑态下所有卡片均支持直接拖四边/四角缩放（置于 overflow-hidden 容器之外防圆角裁切），
 * 选中态仅叠加克制的微细圆点/短线指示。
 */
export function CardResizeHandles({
  cardId,
  title,
  isSelected,
  onResizePointerDown,
}: CardResizeHandlesProps) {
  return (
    <>
      {EDGE_DEFS.map(({ edge, label, cls, dotCls }) => (
        <button
          key={edge}
          type="button"
          data-card-control="resize"
          data-resize-handle={edge}
          aria-label={`拖动${title}${label}调整大小`}
          onPointerDown={(e) => onResizePointerDown(e, cardId, edge)}
          className={`touch-none absolute flex items-center justify-center bg-transparent ${cls}`}
        >
          {isSelected && dotCls && (
            <span className={`${dotCls} bg-accent/85 shadow-xs ring-1 ring-white/80`} />
          )}
        </button>
      ))}

      {CORNER_DEFS.map(({ edge, label, cls }) => (
        <button
          key={edge}
          type="button"
          data-card-control="resize"
          data-resize-handle={edge}
          aria-label={`拖动${title}${label}调整大小`}
          onPointerDown={(e) => onResizePointerDown(e, cardId, edge)}
          className={`touch-none absolute flex items-center justify-center bg-transparent ${cls}`}
        >
          {isSelected && (
            <span className="h-2.5 w-2.5 rounded-full bg-white shadow-sm ring-2 ring-accent" />
          )}
        </button>
      ))}
    </>
  );
}
