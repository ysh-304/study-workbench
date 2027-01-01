import type { CardGridRect } from '../types/models';

export interface SizingLimits {
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

function spansX(a: CardGridRect, b: CardGridRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x;
}

function spansY(a: CardGridRect, b: CardGridRect): boolean {
  return a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * 复刻 PecoFence `clearance::overlaps`：
 * 容差取 `gap / 2`，贴边或间隔标准 `gap` 不视为重叠。
 */
export function boxesOverlap(a: CardGridRect, b: CardGridRect, gap = 0): boolean {
  const t = Math.floor(Math.max(0, gap) / 2);
  return (
    a.x < b.x + b.w - t &&
    a.x + a.w > b.x + t &&
    a.y < b.y + b.h - t &&
    a.y + a.h > b.y + t
  );
}

/** 两矩形在至少一个轴上保持 >= gap 间距。 */
export function boxesApart(a: CardGridRect, b: CardGridRect, gap: number): boolean {
  return (
    a.x >= b.x + b.w + gap ||
    a.x + a.w + gap <= b.x ||
    a.y >= b.y + b.h + gap ||
    a.y + a.h + gap <= b.y
  );
}

/**
 * 复刻 PecoFence `clearance::sizing_limits`：
 * 仅对处于拖动边前方的邻居计算阻停位置（精确留出 gap），已重叠的邻居不计入，
 * 且永不将边缘拉回超过 `cur` 当前所在位置。
 */
export function computeSizingLimits(
  others: readonly CardGridRect[],
  cur: CardGridRect,
  proposed: CardGridRect,
  gap: number,
): SizingLimits {
  let left: number | undefined;
  let top: number | undefined;
  let right: number | undefined;
  let bottom: number | undefined;

  const curR = cur.x + cur.w;
  const curB = cur.y + cur.h;

  for (const o of others) {
    if (o.visible === false || o.id === cur.id) continue;
    const oR = o.x + o.w;
    const oB = o.y + o.h;

    if (spansY(o, proposed)) {
      if (o.x >= curR) {
        const limit = o.x - gap;
        right = right === undefined ? limit : Math.min(right, limit);
      }
      if (oR <= cur.x) {
        const limit = oR + gap;
        left = left === undefined ? limit : Math.max(left, limit);
      }
    }

    if (spansX(o, proposed)) {
      if (o.y >= curB) {
        const limit = o.y - gap;
        bottom = bottom === undefined ? limit : Math.min(bottom, limit);
      }
      if (oB <= cur.y) {
        const limit = oB + gap;
        top = top === undefined ? limit : Math.max(top, limit);
      }
    }
  }

  return {
    left: left !== undefined ? Math.min(left, cur.x) : undefined,
    top: top !== undefined ? Math.min(top, cur.y) : undefined,
    right: right !== undefined ? Math.max(right, curR) : undefined,
    bottom: bottom !== undefined ? Math.max(bottom, curB) : undefined,
  };
}

function searchNearestSpot(
  rect: CardGridRect,
  others: readonly CardGridRect[],
  canvasW: number,
  gap: number,
  keepGap: boolean,
): { x: number; y: number } | null {
  const maxX = Math.max(0, canvasW - rect.w);
  const xsSet = new Set<number>([
    Math.round(rect.x),
    0,
    Math.round(maxX),
  ]);

  let maxBottom = 0;
  const ysSet = new Set<number>([Math.round(rect.y), 0]);

  for (const o of others) {
    xsSet.add(Math.round(o.x + o.w + gap));
    xsSet.add(Math.round(o.x - gap - rect.w));
    xsSet.add(Math.round(o.x));
    xsSet.add(Math.round(o.x + o.w - rect.w));

    ysSet.add(Math.round(o.y + o.h + gap));
    ysSet.add(Math.round(o.y - gap - rect.h));
    ysSet.add(Math.round(o.y));
    ysSet.add(Math.round(o.y + o.h - rect.h));
    if (o.y + o.h > maxBottom) maxBottom = o.y + o.h;
  }

  // 纵向画布可延伸，确保窄屏或密排时永远能找到底部空位
  ysSet.add(Math.round(maxBottom + gap));

  const xs = Array.from(xsSet);
  const ys = Array.from(ysSet);

  let bestDist = Number.POSITIVE_INFINITY;
  let bestSpot: { x: number; y: number } | null = null;

  for (const rawX of xs) {
    const cx = Math.min(maxX, Math.max(0, rawX));
    for (const rawY of ys) {
      const cy = Math.max(0, rawY);
      const cand: CardGridRect = { id: rect.id, x: cx, y: cy, w: rect.w, h: rect.h };

      let valid = true;
      for (const o of others) {
        if (boxesOverlap(cand, o, 0)) {
          valid = false;
          break;
        }
        if (keepGap && !boxesApart(cand, o, gap)) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;

      const dx = cx - rect.x;
      const dy = cy - rect.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist) {
        bestDist = d2;
        bestSpot = { x: cx, y: cy };
      }
    }
  }

  return bestSpot;
}

/**
 * 复刻 PecoFence `clearance::nearest_free`：
 * 在距离目标欧氏距离最近的位置寻找空位（优先四周留出 gap，无解退回严格不重叠）。
 */
export function findNearestFreeSpot(
  rect: CardGridRect,
  others: readonly CardGridRect[],
  canvasW: number,
  gap: number,
): { x: number; y: number } | null {
  const activeOthers = others.filter((o) => o.visible !== false && o.id !== rect.id);
  if (activeOthers.length === 0) {
    return {
      x: Math.min(Math.max(0, canvasW - rect.w), Math.max(0, Math.round(rect.x))),
      y: Math.max(0, Math.round(rect.y)),
    };
  }
  return (
    searchNearestSpot(rect, activeOthers, canvasW, gap, true) ??
    searchNearestSpot(rect, activeOthers, canvasW, gap, false)
  );
}

/**
 * 复刻 PecoFence `clearance::pull_apart`：
 * 按面积降序优先保住大卡片位置，将重叠卡片移至最近不重叠空位。
 */
export function pullApartOverlaps(
  rects: readonly CardGridRect[],
  canvasW: number,
  gap: number,
): CardGridRect[] {
  const next = rects.map((r) => ({ ...r }));
  const order = next
    .map((r, idx) => ({ r, idx }))
    .filter(({ r }) => r.visible !== false)
    .sort((a, b) => {
      const areaDiff = b.r.w * b.r.h - a.r.w * a.r.h;
      if (areaDiff !== 0) return areaDiff;
      if (a.r.y !== b.r.y) return a.r.y - b.r.y;
      if (a.r.x !== b.r.x) return a.r.x - b.r.x;
      return a.r.id.localeCompare(b.r.id);
    });

  const kept: CardGridRect[] = [];
  for (const { idx } of order) {
    const cur = next[idx];
    const covers = kept.some((k) => boxesOverlap(cur, k, gap));
    if (!covers) {
      kept.push(cur);
      continue;
    }

    const others = next.filter((o, j) => j !== idx && o.visible !== false);
    const spot =
      findNearestFreeSpot(cur, others, canvasW, gap) ??
      findNearestFreeSpot(cur, kept, canvasW, gap);

    if (spot) {
      cur.x = spot.x;
      cur.y = spot.y;
    }
    kept.push(cur);
  }

  return next;
}
