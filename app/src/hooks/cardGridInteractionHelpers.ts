import {
  SNAP_DIST_MOUSE_PX,
  SNAP_DIST_TOUCH_PX,
  computeCanvasHeightPx,
  snapMoveRect,
  snapResizeRect,
  type CardPixelConstraint,
  type GuideLine,
  type ResizeEdge,
} from '../core/freeLayoutEngine';
import type { CardGridRect, LayoutSnapOptions } from '../types/models';

export const LONG_PRESS_MS = 400;
export const LONG_PRESS_MOVE_LIMIT_PX = 8;
export const DRAG_START_THRESHOLD_PX = 3;

export const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, label, [role="button"], [role="slider"], [role="tab"], [role="checkbox"], [role="switch"], [contenteditable="true"], [data-no-card-longpress]';

export interface LongPressSession {
  pointerId: number;
  pointerType: string;
  cardId: string;
  startX: number;
  startY: number;
  startScrollTop: number;
  targetEl: HTMLElement;
  timerId: number;
}

export interface ActivePointerSession {
  mode: 'drag' | 'resize';
  edge?: ResizeEdge;
  pointerId: number;
  pointerType: string;
  cardId: string;
  startClientX: number;
  startClientY: number;
  startScrollTop: number;
  lastClientX: number;
  lastClientY: number;
  originLayout: CardGridRect[];
  originRect: CardGridRect;
  started: boolean;
  liveRect: CardGridRect;
  landingOutline: CardGridRect | null;
}

export function getScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>('.app-scroll-region');
}

export function getSnapDistance(pointerType: string): number {
  return pointerType === 'touch' ? SNAP_DIST_TOUCH_PX : SNAP_DIST_MOUSE_PX;
}

export function rectsEqual(a: CardGridRect, b: CardGridRect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.visible === b.visible;
}

export function evaluatePointerStep(
  session: ActivePointerSession,
  dx: number,
  dy: number,
  canvasW: number,
  snapOpts: LayoutSnapOptions,
  constraints: ReadonlyMap<string, CardPixelConstraint>,
  altPressed: boolean,
): { rect: CardGridRect; guides: GuideLine[]; landingOutline: CardGridRect | null } {
  const others = session.originLayout.filter((r) => r.id !== session.cardId);
  const evalOpts = {
    ...snapOpts,
    snapDist: getSnapDistance(session.pointerType),
    altPressed,
  };

  if (session.mode === 'drag') {
    const raw: CardGridRect = {
      ...session.originRect,
      x: session.originRect.x + dx,
      y: session.originRect.y + dy,
    };
    const canvasH = computeCanvasHeightPx(session.originLayout, 240);
    const res = snapMoveRect(raw, others, canvasW, canvasH, evalOpts);
    return {
      rect: res.rect,
      guides: snapOpts.guideLines ? res.guides : [],
      landingOutline: res.landingOutline,
    };
  }

  const res = snapResizeRect(
    session.originRect,
    session.edge ?? 'se',
    dx,
    dy,
    others,
    canvasW,
    constraints.get(session.cardId),
    evalOpts,
  );
  return {
    rect: res.rect,
    guides: snapOpts.guideLines ? res.guides : [],
    landingOutline: null,
  };
}
