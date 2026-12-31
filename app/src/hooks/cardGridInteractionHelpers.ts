import {
  clampCardRect,
  deltaPixelsToGrid,
  resolveGridCollisions,
  type CardSizeConstraint,
  type GridMetrics,
} from '../core/cardGridEngine';
import type { CardGridRect } from '../types/models';

export type ResizeHandle = 'se' | 'e' | 's';

export const LONG_PRESS_MS = 450;
export const LONG_PRESS_MOVE_LIMIT_PX = 8;
export const DRAG_START_THRESHOLD_PX = 4;

export const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, label, [role="button"], [role="slider"], [role="tab"], [role="checkbox"], [role="switch"], [contenteditable="true"], [data-no-card-longpress]';

export interface LongPressSession {
  pointerId: number;
  cardId: string;
  startX: number;
  startY: number;
  startScrollTop: number;
  targetEl: HTMLElement;
  timerId: number;
}

export interface ActivePointerSession {
  mode: 'drag' | 'resize';
  handle?: ResizeHandle;
  pointerId: number;
  cardId: string;
  startClientX: number;
  startClientY: number;
  startScrollTop: number;
  lastClientX: number;
  lastClientY: number;
  originLayout: CardGridRect[];
  originRect: CardGridRect;
  started: boolean;
  lastSnappedKey: string;
  previewLayout: CardGridRect[] | null;
  ghostRect: CardGridRect | null;
}

export function getScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>('.app-scroll-region');
}

export function layoutsEqual(a: CardGridRect[], b: CardGridRect[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.x !== y.x ||
      x.y !== y.y ||
      x.w !== y.w ||
      x.h !== y.h ||
      x.visible !== y.visible
    ) {
      return false;
    }
  }
  return true;
}

export function rectKey(r: CardGridRect): string {
  return `${r.x}:${r.y}:${r.w}:${r.h}`;
}

export function computeSnappedInteraction(
  session: ActivePointerSession,
  totalDx: number,
  totalDy: number,
  metrics: GridMetrics,
  cols: number,
  constraints: ReadonlyMap<string, CardSizeConstraint>,
): { changed: boolean; key: string; resolved?: CardGridRect[]; ghost?: CardGridRect } {
  const { dCols, dRows } = deltaPixelsToGrid(totalDx, totalDy, metrics);

  if (session.mode === 'drag') {
    const target = clampCardRect(
      {
        ...session.originRect,
        x: session.originRect.x + dCols,
        y: session.originRect.y + dRows,
      },
      cols,
      constraints.get(session.cardId),
    );
    const key = rectKey(target);
    if (key === session.lastSnappedKey) return { changed: false, key };
    const resolved = resolveGridCollisions(
      session.originLayout,
      session.cardId,
      { x: target.x, y: target.y },
      cols,
      constraints,
    );
    const ghost = resolved.find((item) => item.id === session.cardId) ?? target;
    return { changed: true, key, resolved, ghost };
  }

  const handle = session.handle ?? 'se';
  const nextW = handle === 's' ? session.originRect.w : session.originRect.w + dCols;
  const nextH = handle === 'e' ? session.originRect.h : session.originRect.h + dRows;
  const target = clampCardRect(
    { ...session.originRect, w: nextW, h: nextH },
    cols,
    constraints.get(session.cardId),
  );
  const key = rectKey(target);
  if (key === session.lastSnappedKey) return { changed: false, key };
  const resolved = resolveGridCollisions(
    session.originLayout,
    session.cardId,
    { w: target.w, h: target.h },
    cols,
    constraints,
  );
  const ghost = resolved.find((item) => item.id === session.cardId) ?? target;
  return { changed: true, key, resolved, ghost };
}
