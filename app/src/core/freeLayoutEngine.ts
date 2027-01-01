import type { CardGridRect, LayoutSnapOptions } from '../types/models';
import {
  boxesOverlap,
  computeSizingLimits,
  findNearestFreeSpot,
} from './freeLayoutClearance';
import {
  DEFAULT_MAX_H_PX,
  type CardPixelConstraint,
} from './freeLayoutNormalize';

export {
  boxesOverlap,
  boxesApart,
  computeSizingLimits,
  findNearestFreeSpot,
  pullApartOverlaps,
} from './freeLayoutClearance';
export {
  DEFAULT_GAP_PX,
  WIDE_REF_WIDTH,
  COMPACT_REF_WIDTH,
  DEFAULT_MAX_H_PX,
  DEFAULT_LAYOUT_SNAP_OPTIONS,
  normalizeLayoutSnapOptions,
  computeCanvasHeightPx,
  projectLayoutToWidth,
  convertLegacyGridToFree,
  normalizeFreePageLayout,
  bringCardToFront,
  restoreCardVisible,
  mergeSubsetLayout,
  type CardPixelConstraint,
} from './freeLayoutNormalize';

export const SNAP_DIST_MOUSE_PX = 9;
export const SNAP_DIST_TOUCH_PX = 12;
export const EDIT_CANVAS_EXTRA_PX = 240;

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface GuideLine {
  vertical: boolean;
  at: number;
  from: number;
  to: number;
  kind: 'edge' | 'center';
}

export interface SnapEvalOptions extends LayoutSnapOptions {
  snapDist?: number;
  altPressed?: boolean;
}

export interface MoveSnapResult {
  rect: CardGridRect;
  guides: GuideLine[];
  landingOutline: CardGridRect | null;
}

export interface ResizeSnapResult {
  rect: CardGridRect;
  guides: GuideLine[];
}

function edgeFlags(edge: ResizeEdge) {
  return {
    left: edge.includes('w'),
    right: edge.includes('e'),
    top: edge.includes('n'),
    bottom: edge.includes('s'),
  };
}

/**
 * 复刻 PecoFence `alignment_guides`：
 * 计算与任意其他可见卡片四边齐平的合并参考线，以及画布水平中轴参考线。
 */
export function computeAlignmentGuides(
  rect: CardGridRect,
  others: readonly CardGridRect[],
  canvasW: number,
  canvasH: number,
  filterEdges?: { left: boolean; right: boolean; top: boolean; bottom: boolean },
): GuideLine[] {
  const lines: GuideLine[] = [];
  const tol = 1;

  const add = (
    vertical: boolean,
    at: number,
    from: number,
    to: number,
    kind: 'edge' | 'center',
  ) => {
    const roundedAt = Math.round(at);
    const existing = lines.find(
      (g) => g.vertical === vertical && g.kind === kind && Math.abs(g.at - roundedAt) <= tol,
    );
    if (existing) {
      existing.from = Math.min(existing.from, from);
      existing.to = Math.max(existing.to, to);
      return;
    }
    lines.push({ vertical, at: roundedAt, from, to, kind });
  };

  const rL = rect.x;
  const rR = rect.x + rect.w;
  const rT = rect.y;
  const rB = rect.y + rect.h;

  for (const o of others) {
    if (o.visible === false || o.id === rect.id) continue;
    const oL = o.x;
    const oR = o.x + o.w;
    const oT = o.y;
    const oB = o.y + o.h;

    const vFrom = Math.min(rT, oT);
    const vTo = Math.max(rB, oB);
    if ((!filterEdges || filterEdges.left) && (Math.abs(rL - oL) <= tol || Math.abs(rL - oR) <= tol)) {
      add(true, rL, vFrom, vTo, 'edge');
    }
    if ((!filterEdges || filterEdges.right) && (Math.abs(rR - oL) <= tol || Math.abs(rR - oR) <= tol)) {
      add(true, rR, vFrom, vTo, 'edge');
    }

    const hFrom = Math.min(rL, oL);
    const hTo = Math.max(rR, oR);
    if ((!filterEdges || filterEdges.top) && (Math.abs(rT - oT) <= tol || Math.abs(rT - oB) <= tol)) {
      add(false, rT, hFrom, hTo, 'edge');
    }
    if ((!filterEdges || filterEdges.bottom) && (Math.abs(rB - oT) <= tol || Math.abs(rB - oB) <= tol)) {
      add(false, rB, hFrom, hTo, 'edge');
    }
  }

  // 拖动时对齐画布水平中轴线
  if (!filterEdges && canvasW > 0) {
    const centerX = canvasW / 2;
    if (Math.abs(rect.x + rect.w / 2 - centerX) <= tol) {
      add(true, centerX, 0, Math.max(canvasH, rB), 'center');
    }
  }

  return lines;
}

/**
 * 拖动 1:1 连续磁吸：
 * - 邻居卡片保持静止不动；
 * - 未重叠时返回对齐参考线（即使关闭磁吸或按住 Alt，手工拉齐也会显示）；
 * - 若 `!allowOverlap` 且压到其他卡片，则返回欧氏距离最近的 `landingOutline` 并暂隐普通参考线。
 */
export function snapMoveRect(
  rawRect: CardGridRect,
  others: readonly CardGridRect[],
  canvasW: number,
  canvasH: number,
  opts: SnapEvalOptions,
): MoveSnapResult {
  const gap = Math.max(0, opts.gapPx);
  const dist = opts.snapDist ?? SNAP_DIST_MOUSE_PX;
  const activeOthers = others.filter((o) => o.visible !== false && o.id !== rawRect.id);
  const maxX = Math.max(0, canvasW - rawRect.w);

  let x = Math.min(maxX, Math.max(0, rawRect.x));
  let y = Math.max(0, rawRect.y);

  if (opts.snapEnabled && !opts.altPressed) {
    let bestDx: number | null = null;
    let bestDy: number | null = null;
    const considerX = (candX: number) => {
      const clamped = Math.min(maxX, Math.max(0, candX));
      const d = clamped - x;
      if (Math.abs(d) <= dist && (bestDx === null || Math.abs(d) < Math.abs(bestDx))) {
        bestDx = d;
      }
    };
    const considerY = (candY: number) => {
      const clamped = Math.max(0, candY);
      const d = clamped - y;
      if (Math.abs(d) <= dist && (bestDy === null || Math.abs(d) < Math.abs(bestDy))) {
        bestDy = d;
      }
    };

    const reach = gap + dist;
    for (const o of activeOthers) {
      const overlapY = y < o.y + o.h + reach && y + rawRect.h > o.y - reach;
      const overlapX = x < o.x + o.w + reach && x + rawRect.w > o.x - reach;
      if (overlapY) {
        considerX(o.x + o.w + gap);
        considerX(o.x - gap - rawRect.w);
      }
      if (overlapX) {
        considerY(o.y + o.h + gap);
        considerY(o.y - gap - rawRect.h);
      }
      considerX(o.x);
      considerX(o.x + o.w - rawRect.w);
      considerY(o.y);
      considerY(o.y + o.h - rawRect.h);
    }

    considerX(0);
    considerX(maxX);
    if (canvasW > 0) considerX(canvasW / 2 - rawRect.w / 2);
    considerY(0);

    if (bestDx !== null) x += bestDx;
    if (bestDy !== null) y += bestDy;
  }

  const rect: CardGridRect = { ...rawRect, x: Math.round(x), y: Math.round(y) };

  if (!opts.allowOverlap && activeOthers.some((o) => boxesOverlap(rect, o, gap))) {
    const spot = findNearestFreeSpot(rect, activeOthers, canvasW, gap);
    const landingOutline = spot
      ? { ...rect, x: Math.round(spot.x), y: Math.round(spot.y) }
      : null;
    return { rect, guides: [], landingOutline };
  }

  const guides = computeAlignmentGuides(
    rect,
    activeOthers,
    canvasW,
    Math.max(canvasH, rect.y + rect.h),
  );
  return { rect, guides, landingOutline: null };
}

function collectEdgeTargets(
  others: readonly CardGridRect[],
  rect: CardGridRect,
  vertical: boolean,
  maxSide: boolean,
  canvasW: number,
  gap: number,
  dist: number,
): number[] {
  const targets: number[] = [];
  for (const o of others) {
    if (vertical) {
      const across = rect.y < o.y + o.h + dist && rect.y + rect.h > o.y - dist;
      targets.push(o.x, o.x + o.w);
      if (across) targets.push(maxSide ? o.x - gap : o.x + o.w + gap);
    } else {
      const across = rect.x < o.x + o.w + dist && rect.x + rect.w > o.x - dist;
      targets.push(o.y, o.y + o.h);
      if (across) targets.push(maxSide ? o.y - gap : o.y + o.h + gap);
    }
  }
  if (vertical) {
    targets.push(maxSide ? canvasW : 0);
  } else if (!maxSide) {
    targets.push(0);
  }
  return targets;
}

function snapEdgeCoord(
  anchor: number,
  edgePos: number,
  sign: 1 | -1,
  minSize: number,
  maxSize: number,
  targets: readonly number[],
  dist: number,
): number {
  let bestTarget: number | null = null;
  let bestDelta = dist + 1;
  for (const t of targets) {
    const size = (t - anchor) * sign;
    if (size < minSize || size > maxSize) continue;
    const d = Math.abs(t - edgePos);
    if (d <= dist && d < bestDelta) {
      bestDelta = d;
      bestTarget = t;
    }
  }
  if (bestTarget !== null) return bestTarget;
  const clampedSize = Math.min(maxSize, Math.max(minSize, (edgePos - anchor) * sign));
  return anchor + sign * clampedSize;
}

/**
 * 复刻 PecoFence `size_among`：
 * 8 向连续缩放，反侧边严格锚定不动；遇前方邻居精确停在 `gap` 处不推飞邻居。
 */
export function snapResizeRect(
  origin: CardGridRect,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  others: readonly CardGridRect[],
  canvasW: number,
  constraint: CardPixelConstraint | undefined,
  opts: SnapEvalOptions,
): ResizeSnapResult {
  const gap = Math.max(0, opts.gapPx);
  const dist = opts.snapDist ?? SNAP_DIST_MOUSE_PX;
  const activeOthers = others.filter((o) => o.visible !== false && o.id !== origin.id);
  const edges = edgeFlags(edge);

  const minW = Math.min(Math.max(64, canvasW), Math.max(64, constraint?.minW ?? 112));
  const maxW = Math.min(Math.max(minW, canvasW), constraint?.maxW ?? Math.max(canvasW, minW));
  const minH = Math.max(64, constraint?.minH ?? 96);
  const maxH = Math.max(minH, constraint?.maxH ?? DEFAULT_MAX_H_PX);

  let l = origin.x;
  let r = origin.x + origin.w;
  let t = origin.y;
  let b = origin.y + origin.h;

  if (edges.right) r = Math.min(canvasW, r + dx);
  if (edges.left) l = Math.max(0, l + dx);
  if (edges.bottom) b = b + dy;
  if (edges.top) t = Math.max(0, t + dy);

  const snapOn = opts.snapEnabled && !opts.altPressed;
  const curProbe: CardGridRect = { id: origin.id, x: l, y: t, w: r - l, h: b - t };

  if (edges.right) {
    const targets = snapOn ? collectEdgeTargets(activeOthers, curProbe, true, true, canvasW, gap, dist) : [];
    r = snapEdgeCoord(l, r, 1, minW, Math.min(maxW, canvasW - l), targets, dist);
  } else if (edges.left) {
    const targets = snapOn ? collectEdgeTargets(activeOthers, curProbe, true, false, canvasW, gap, dist) : [];
    l = snapEdgeCoord(r, l, -1, minW, Math.min(maxW, r), targets, dist);
  }

  if (edges.bottom) {
    const targets = snapOn ? collectEdgeTargets(activeOthers, curProbe, false, true, canvasW, gap, dist) : [];
    b = snapEdgeCoord(t, b, 1, minH, maxH, targets, dist);
  } else if (edges.top) {
    const targets = snapOn ? collectEdgeTargets(activeOthers, curProbe, false, false, canvasW, gap, dist) : [];
    t = snapEdgeCoord(b, t, -1, minH, Math.min(maxH, b), targets, dist);
  }

  const proposed: CardGridRect = { id: origin.id, x: l, y: t, w: r - l, h: b - t };
  if (!opts.allowOverlap) {
    const lim = computeSizingLimits(activeOthers, origin, proposed, gap);
    if (edges.right && lim.right !== undefined) r = Math.min(r, lim.right);
    if (edges.left && lim.left !== undefined) l = Math.max(l, lim.left);
    if (edges.bottom && lim.bottom !== undefined) b = Math.min(b, lim.bottom);
    if (edges.top && lim.top !== undefined) t = Math.max(t, lim.top);
  }

  if (edges.right && r - l < minW) r = Math.min(canvasW, l + minW);
  if (edges.left && r - l < minW) l = Math.max(0, r - minW);
  if (edges.bottom && b - t < minH) b = t + minH;
  if (edges.top && b - t < minH) t = Math.max(0, b - minH);

  const rect: CardGridRect = {
    ...origin,
    x: Math.round(l),
    y: Math.round(t),
    w: Math.round(Math.max(minW, r - l)),
    h: Math.round(Math.max(minH, b - t)),
  };

  return {
    rect,
    guides: computeAlignmentGuides(rect, activeOthers, canvasW, rect.y + rect.h, edges),
  };
}
