import type { CardGridRect, GridBreakpointKey } from '../types/models';

export const WIDE_COLS = 12;
export const COMPACT_COLS = 4;
export const ROW_UNIT_PX = 56;
export const GRID_GAP_PX = 16;
export const DEFAULT_MAX_H = 24;
export const MAX_GRID_Y = 80;
export const EDIT_CANVAS_EXTRA_ROWS = 4;

export interface CardSizeConstraint {
  id: string;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
}

export interface GridMetrics {
  cols: number;
  containerWidth: number;
  colWidth: number;
  rowUnit: number;
  gap: number;
}

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clampInt(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? Math.round(value) : min;
  return Math.min(max, Math.max(min, safe));
}

export function getColsForBreakpoint(bp: GridBreakpointKey): number {
  return bp === 'wide' ? WIDE_COLS : COMPACT_COLS;
}

export function computeGridMetrics(
  containerWidth: number,
  cols: number,
  rowUnit = ROW_UNIT_PX,
  gap = GRID_GAP_PX,
): GridMetrics {
  const safeCols = Math.max(1, cols);
  const colWidth =
    containerWidth > 0 ? Math.max(16, (containerWidth - (safeCols - 1) * gap) / safeCols) : 0;
  return {
    cols: safeCols,
    containerWidth: Math.max(0, containerWidth),
    colWidth,
    rowUnit,
    gap,
  };
}

export function rectToPixels(
  rect: Pick<CardGridRect, 'x' | 'y' | 'w' | 'h'>,
  m: GridMetrics,
): PixelRect {
  const left = rect.x * (m.colWidth + m.gap);
  const top = rect.y * (m.rowUnit + m.gap);
  const width = rect.w * m.colWidth + Math.max(0, rect.w - 1) * m.gap;
  const height = rect.h * m.rowUnit + Math.max(0, rect.h - 1) * m.gap;
  return { left, top, width, height };
}

export function deltaPixelsToGrid(
  dx: number,
  dy: number,
  m: GridMetrics,
): { dCols: number; dRows: number } {
  const colStep = m.colWidth + m.gap;
  const rowStep = m.rowUnit + m.gap;
  return {
    dCols: colStep > 0 ? Math.round(dx / colStep) : 0,
    dRows: rowStep > 0 ? Math.round(dy / rowStep) : 0,
  };
}

export function computeCanvasHeightPx(
  items: CardGridRect[],
  extraRows = 0,
  rowUnit = ROW_UNIT_PX,
  gap = GRID_GAP_PX,
): number {
  let maxBottomRow = 4;
  for (const item of items) {
    if (item.visible === false) continue;
    const bottom = item.y + item.h;
    if (bottom > maxBottomRow) maxBottomRow = bottom;
  }
  const totalRows = maxBottomRow + Math.max(0, extraRows);
  return totalRows * rowUnit + Math.max(0, totalRows - 1) * gap;
}

export function rectsOverlap(a: CardGridRect, b: CardGridRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function clampCardRect(
  rect: CardGridRect,
  cols: number,
  constraint?: CardSizeConstraint,
): CardGridRect {
  const safeCols = Math.max(1, cols);
  const minW = Math.min(safeCols, Math.max(1, constraint?.minW ?? 1));
  const maxW = Math.min(safeCols, Math.max(minW, constraint?.maxW ?? safeCols));
  const minH = Math.max(1, constraint?.minH ?? 1);
  const maxH = Math.max(minH, constraint?.maxH ?? DEFAULT_MAX_H);

  const w = clampInt(rect.w, minW, maxW);
  const h = clampInt(rect.h, minH, maxH);
  const x = clampInt(rect.x, 0, Math.max(0, safeCols - w));
  const y = clampInt(rect.y, 0, MAX_GRID_Y);

  return {
    id: rect.id,
    x,
    y,
    w,
    h,
    ...(rect.visible !== undefined ? { visible: rect.visible } : {}),
  };
}

function compareRectsDeterministic(a: CardGridRect, b: CardGridRect): number {
  if (a.y !== b.y) return a.y - b.y;
  if (a.x !== b.x) return a.x - b.x;
  return a.id.localeCompare(b.id);
}

/**
 * 基于拖动开始前的快照执行确定性级联推挤避让（无强制上吸，保留自由留白）。
 * 隐藏卡片不参与碰撞检测与推挤。
 */
export function resolveGridCollisions(
  originLayout: CardGridRect[],
  activeId: string,
  targetRect: Partial<Pick<CardGridRect, 'x' | 'y' | 'w' | 'h'>>,
  cols: number,
  constraints: ReadonlyMap<string, CardSizeConstraint>,
): CardGridRect[] {
  const layout = originLayout.map((item) => ({ ...item }));
  const byId = new Map<string, CardGridRect>();
  for (const item of layout) {
    byId.set(item.id, item);
  }

  const active = byId.get(activeId);
  if (!active) return layout;

  const clampedActive = clampCardRect(
    {
      ...active,
      x: targetRect.x ?? active.x,
      y: targetRect.y ?? active.y,
      w: targetRect.w ?? active.w,
      h: targetRect.h ?? active.h,
    },
    cols,
    constraints.get(activeId),
  );
  active.x = clampedActive.x;
  active.y = clampedActive.y;
  active.w = clampedActive.w;
  active.h = clampedActive.h;

  if (active.visible === false) return layout;

  // 确定性 BFS 级联下推
  const queue: string[] = [activeId];
  const maxIterations = Math.max(64, layout.length * layout.length * 4);
  let iterations = 0;

  while (queue.length > 0 && iterations < maxIterations) {
    iterations += 1;
    const blockerId = queue.shift()!;
    const blocker = byId.get(blockerId);
    if (!blocker || blocker.visible === false) continue;

    const colliders = layout
      .filter(
        (cand) =>
          cand.id !== blockerId &&
          cand.id !== activeId &&
          cand.visible !== false &&
          rectsOverlap(blocker, cand),
      )
      .sort(compareRectsDeterministic);

    for (const mover of colliders) {
      let nextY = Math.max(mover.y, blocker.y + blocker.h);
      if (blockerId !== activeId) {
        const probe = { ...mover, y: nextY };
        if (rectsOverlap(active, probe)) {
          nextY = Math.max(nextY, active.y + active.h);
        }
      }
      if (nextY > mover.y) {
        mover.y = nextY;
        queue.push(mover.id);
      }
    }
  }

  // 保底零重叠校验扫描（锚定 activeId 不动）
  const placed: CardGridRect[] = [active];
  const rest = layout
    .filter((item) => item.id !== activeId && item.visible !== false)
    .sort(compareRectsDeterministic);

  for (const cur of rest) {
    let safety = 0;
    while (safety <= placed.length * 2) {
      let maxBlockerBottom = -1;
      for (const other of placed) {
        if (rectsOverlap(cur, other)) {
          const bottom = other.y + other.h;
          if (bottom > maxBlockerBottom) maxBlockerBottom = bottom;
        }
      }
      if (maxBlockerBottom < 0) break;
      cur.y = Math.max(cur.y + 1, maxBlockerBottom);
      safety += 1;
    }
    placed.push(cur);
  }

  return layout;
}

export function normalizePageLayout(
  rawItems: CardGridRect[] | undefined,
  defaultItems: CardGridRect[],
  cols: number,
  constraints: ReadonlyMap<string, CardSizeConstraint>,
  allowHide: boolean,
): CardGridRect[] {
  const defaultById = new Map<string, CardGridRect>();
  const defaultOrder = new Map<string, number>();
  defaultItems.forEach((item, idx) => {
    defaultById.set(item.id, item);
    defaultOrder.set(item.id, idx);
  });

  const collected = new Map<string, CardGridRect>();
  if (Array.isArray(rawItems)) {
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
      if (!defaultById.has(raw.id) || collected.has(raw.id)) continue;
      const fallback = defaultById.get(raw.id)!;
      const clamped = clampCardRect(
        {
          id: raw.id,
          x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : fallback.x,
          y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : fallback.y,
          w: typeof raw.w === 'number' && Number.isFinite(raw.w) ? raw.w : fallback.w,
          h: typeof raw.h === 'number' && Number.isFinite(raw.h) ? raw.h : fallback.h,
          visible: allowHide
            ? typeof raw.visible === 'boolean'
              ? raw.visible
              : fallback.visible ?? true
            : true,
        },
        cols,
        constraints.get(raw.id),
      );
      collected.set(raw.id, clamped);
    }
  }

  for (const fallback of defaultItems) {
    if (!collected.has(fallback.id)) {
      collected.set(
        fallback.id,
        clampCardRect(
          { ...fallback, visible: allowHide ? fallback.visible ?? true : true },
          cols,
          constraints.get(fallback.id),
        ),
      );
    }
  }

  const visibleSorted = Array.from(collected.values())
    .filter((item) => item.visible !== false)
    .sort((a, b) => {
      if (a.y !== b.y) return a.y - b.y;
      if (a.x !== b.x) return a.x - b.x;
      return (defaultOrder.get(a.id) ?? 0) - (defaultOrder.get(b.id) ?? 0);
    });

  const placed: CardGridRect[] = [];
  for (const cur of visibleSorted) {
    let safety = 0;
    while (safety <= placed.length * 2) {
      let maxBlockerBottom = -1;
      for (const other of placed) {
        if (rectsOverlap(cur, other)) {
          const bottom = other.y + other.h;
          if (bottom > maxBlockerBottom) maxBlockerBottom = bottom;
        }
      }
      if (maxBlockerBottom < 0) break;
      cur.y = Math.max(cur.y + 1, maxBlockerBottom);
      safety += 1;
    }
    placed.push(cur);
  }

  return defaultItems.map((def) => ({ ...collected.get(def.id)! }));
}

export function restoreCardVisible(
  layout: CardGridRect[],
  cardId: string,
  cols: number,
  constraints: ReadonlyMap<string, CardSizeConstraint>,
): CardGridRect[] {
  const next = layout.map((item) => (item.id === cardId ? { ...item, visible: true } : { ...item }));
  const target = next.find((item) => item.id === cardId);
  if (!target) return next;
  return resolveGridCollisions(
    next,
    cardId,
    { x: target.x, y: target.y, w: target.w, h: target.h },
    cols,
    constraints,
  );
}

export function mergeSubsetLayout(
  fullLayout: CardGridRect[],
  updatedSubset: CardGridRect[],
): CardGridRect[] {
  const subsetById = new Map<string, CardGridRect>();
  for (const item of updatedSubset) {
    subsetById.set(item.id, { ...item });
  }
  return fullLayout.map((item) => subsetById.get(item.id) ?? { ...item });
}
