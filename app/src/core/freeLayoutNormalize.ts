import type { CardGridRect, GridBreakpointKey, LayoutSnapOptions } from '../types/models';
import {
  boxesOverlap,
  findNearestFreeSpot,
  pullApartOverlaps,
} from './freeLayoutClearance';

export const DEFAULT_GAP_PX = 14;
export const WIDE_REF_WIDTH = 960;
export const COMPACT_REF_WIDTH = 358;
export const DEFAULT_MAX_H_PX = 1600;

export const DEFAULT_LAYOUT_SNAP_OPTIONS: LayoutSnapOptions = {
  snapEnabled: true,
  guideLines: true,
  allowOverlap: false,
  gapPx: DEFAULT_GAP_PX,
};

export interface CardPixelConstraint {
  id: string;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
}

export function normalizeLayoutSnapOptions(
  raw?: Partial<LayoutSnapOptions>,
): LayoutSnapOptions {
  const gapRaw =
    typeof raw?.gapPx === 'number' && Number.isFinite(raw.gapPx) ? raw.gapPx : DEFAULT_GAP_PX;
  return {
    snapEnabled: typeof raw?.snapEnabled === 'boolean' ? raw.snapEnabled : true,
    guideLines: typeof raw?.guideLines === 'boolean' ? raw.guideLines : true,
    allowOverlap: typeof raw?.allowOverlap === 'boolean' ? raw.allowOverlap : false,
    gapPx: Math.min(32, Math.max(0, Math.round(gapRaw))),
  };
}

export function computeCanvasHeightPx(rects: readonly CardGridRect[], extraPx = 0): number {
  let maxBottom = 280;
  for (const r of rects) {
    if (r.visible === false) continue;
    const bottom = r.y + r.h;
    if (bottom > maxBottom) maxBottom = bottom;
  }
  return Math.round(maxBottom + Math.max(0, extraPx));
}

/** 仅在渲染态按比例投影水平坐标与宽度，严禁反向覆写持久化坐标。 */
export function projectLayoutToWidth(
  rects: readonly CardGridRect[],
  savedRefWidth: number,
  targetWidth: number,
  constraints: ReadonlyMap<string, CardPixelConstraint>,
  gap: number,
  allowOverlap: boolean,
): CardGridRect[] {
  if (targetWidth <= 0 || savedRefWidth <= 0 || Math.abs(targetWidth - savedRefWidth) <= 1) {
    return rects.map((r) => ({ ...r }));
  }
  const ratio = targetWidth / savedRefWidth;
  const projected = rects.map((r) => {
    const c = constraints.get(r.id);
    const minW = Math.min(targetWidth, Math.max(64, c?.minW ?? 112));
    const maxW = Math.min(targetWidth, Math.max(minW, c?.maxW ?? targetWidth));
    const w = Math.round(Math.min(maxW, Math.max(minW, r.w * ratio)));
    const x = Math.round(Math.min(Math.max(0, targetWidth - w), Math.max(0, r.x * ratio)));
    return { ...r, x, w };
  });
  return allowOverlap ? projected : pullApartOverlaps(projected, targetWidth, gap);
}

/** 将 v0.8.0 的 12/4 列离散网格坐标无损换算为连续逻辑像素。 */
export function convertLegacyGridToFree(
  gridRects: readonly CardGridRect[],
  bp: GridBreakpointKey,
): CardGridRect[] {
  const cols = bp === 'wide' ? 12 : 4;
  const refW = bp === 'wide' ? WIDE_REF_WIDTH : COMPACT_REF_WIDTH;
  const legacyRow = 56;
  const legacyGap = 16;
  const colW = (refW - (cols - 1) * legacyGap) / cols;

  return gridRects.map((r) => ({
    ...r,
    x: Math.round(Math.max(0, r.x) * (colW + legacyGap)),
    y: Math.round(Math.max(0, r.y) * (legacyRow + legacyGap)),
    w: Math.round(Math.max(1, r.w) * colW + Math.max(0, r.w - 1) * legacyGap),
    h: Math.round(Math.max(1, r.h) * legacyRow + Math.max(0, r.h - 1) * legacyGap),
  }));
}

export function normalizeFreePageLayout(
  rawItems: readonly CardGridRect[] | undefined,
  defaultItems: readonly CardGridRect[],
  refWidth: number,
  constraints: ReadonlyMap<string, CardPixelConstraint>,
  allowHide: boolean,
  gap: number,
  allowOverlap: boolean,
): CardGridRect[] {
  const defById = new Map(defaultItems.map((d) => [d.id, d]));
  const collected = new Map<string, CardGridRect>();

  if (Array.isArray(rawItems)) {
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
      if (!defById.has(raw.id) || collected.has(raw.id)) continue;
      const def = defById.get(raw.id)!;
      const c = constraints.get(raw.id);
      const minW = Math.min(refWidth, Math.max(64, c?.minW ?? 112));
      const minH = Math.max(64, c?.minH ?? 96);
      const w = Math.round(
        Math.min(refWidth, Math.max(minW, Number.isFinite(raw.w) ? raw.w : def.w)),
      );
      const h = Math.round(
        Math.min(DEFAULT_MAX_H_PX, Math.max(minH, Number.isFinite(raw.h) ? raw.h : def.h)),
      );
      const x = Math.round(
        Math.min(Math.max(0, refWidth - w), Math.max(0, Number.isFinite(raw.x) ? raw.x : def.x)),
      );
      const y = Math.round(Math.max(0, Number.isFinite(raw.y) ? raw.y : def.y));
      collected.set(raw.id, {
        id: raw.id,
        x,
        y,
        w,
        h,
        visible: allowHide
          ? typeof raw.visible === 'boolean'
            ? raw.visible
            : def.visible ?? true
          : true,
        z: typeof raw.z === 'number' && Number.isFinite(raw.z) ? Math.round(raw.z) : 0,
      });
    }
  }

  const ordered = defaultItems.map((def, idx) => {
    const item = collected.get(def.id);
    if (item) return item;
    return { ...def, visible: allowHide ? def.visible ?? true : true, z: idx };
  });

  return allowOverlap ? ordered : pullApartOverlaps(ordered, refWidth, gap);
}

export function bringCardToFront(rects: readonly CardGridRect[], cardId: string): CardGridRect[] {
  let maxZ = 0;
  for (const r of rects) {
    if ((r.z ?? 0) > maxZ) maxZ = r.z ?? 0;
  }
  const nextZ = maxZ + 1;
  return rects.map((r) => (r.id === cardId ? { ...r, z: nextZ } : { ...r }));
}

export function restoreCardVisible(
  rects: readonly CardGridRect[],
  cardId: string,
  canvasW: number,
  gap: number,
  allowOverlap: boolean,
): CardGridRect[] {
  const next = rects.map((r) => (r.id === cardId ? { ...r, visible: true } : { ...r }));
  const target = next.find((r) => r.id === cardId);
  if (!target || allowOverlap) return bringCardToFront(next, cardId);
  const others = next.filter((o) => o.id !== cardId && o.visible !== false);
  if (others.some((o) => boxesOverlap(target, o, gap))) {
    const spot = findNearestFreeSpot(target, others, canvasW, gap);
    if (spot) {
      target.x = spot.x;
      target.y = spot.y;
    }
  }
  return bringCardToFront(next, cardId);
}

export function mergeSubsetLayout(
  fullLayout: readonly CardGridRect[],
  updatedSubset: readonly CardGridRect[],
): CardGridRect[] {
  const byId = new Map(updatedSubset.map((r) => [r.id, { ...r }]));
  return fullLayout.map((item) => byId.get(item.id) ?? { ...item });
}
