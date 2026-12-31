import { describe, expect, it } from 'vitest';
import type { CardGridRect, DashboardSettings } from '../types/models';
import {
  COMPACT_COLS,
  WIDE_COLS,
  clampCardRect,
  computeCanvasHeightPx,
  deltaPixelsToGrid,
  getColsForBreakpoint,
  mergeSubsetLayout,
  normalizePageLayout,
  rectToPixels,
  rectsOverlap,
  resolveGridCollisions,
  restoreCardVisible,
  computeGridMetrics,
  type CardSizeConstraint,
} from './cardGridEngine';
import {
  EDITABLE_PAGE_IDS,
  PAGE_LAYOUT_DEFINITIONS,
  getDefaultPageRects,
  getPageConstraints,
  isPageCardEnabledByModules,
  migrateLegacyDashboardLayout,
  normalizePageLayoutsMap,
} from './pageLayouts';

function assertNoOverlap(items: CardGridRect[]) {
  const visible = items.filter((item) => item.visible !== false);
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      expect(
        rectsOverlap(visible[i], visible[j]),
        `Overlap detected between ${visible[i].id} and ${visible[j].id}`,
      ).toBe(false);
    }
  }
}

describe('cardGridEngine & pageLayouts', () => {
  it('defines valid non-overlapping default wide & compact layouts for all 6 pages', () => {
    for (const pageId of EDITABLE_PAGE_IDS) {
      const def = PAGE_LAYOUT_DEFINITIONS[pageId];
      for (const bp of ['wide', 'compact'] as const) {
        const cols = getColsForBreakpoint(bp);
        const rects = getDefaultPageRects(pageId, bp);
        const constraints = getPageConstraints(pageId, bp);

        expect(rects.length).toBe(def.cards.length);
        for (const rect of rects) {
          const c = constraints.get(rect.id)!;
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.w).toBeGreaterThanOrEqual(c.minW);
          expect(rect.h).toBeGreaterThanOrEqual(c.minH);
          expect(rect.x + rect.w).toBeLessThanOrEqual(cols);
        }
        assertNoOverlap(rects);
      }
    }
    expect(getColsForBreakpoint('wide')).toBe(WIDE_COLS);
    expect(getColsForBreakpoint('compact')).toBe(COMPACT_COLS);
  });

  it('preserves free whitespace without forcing upward compaction', () => {
    const constraints = new Map<string, CardSizeConstraint>([
      ['a', { id: 'a', minW: 2, minH: 2 }],
      ['b', { id: 'b', minW: 2, minH: 2 }],
    ]);
    const origin: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 3, visible: true },
      { id: 'b', x: 6, y: 2, w: 4, h: 3, visible: true },
    ];
    const moved = resolveGridCollisions(origin, 'a', { x: 6, y: 8 }, 12, constraints);
    const a = moved.find((item) => item.id === 'a')!;
    const b = moved.find((item) => item.id === 'b')!;

    expect(a).toMatchObject({ x: 6, y: 8, w: 4, h: 3 });
    // Unrelated card b stays exactly where it was; neither card gets pulled up to y=0
    expect(b).toMatchObject({ x: 6, y: 2, w: 4, h: 3 });
    expect(origin[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('cascades collisions deterministically across multiple cards and guarantees zero overlap', () => {
    const constraints = new Map<string, CardSizeConstraint>([
      ['a', { id: 'a', minW: 2, minH: 2 }],
      ['b', { id: 'b', minW: 2, minH: 2 }],
      ['c', { id: 'c', minW: 2, minH: 2 }],
    ]);
    const origin: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 3, visible: true },
      { id: 'b', x: 4, y: 0, w: 4, h: 3, visible: true },
      { id: 'c', x: 4, y: 3, w: 4, h: 3, visible: true },
    ];
    const next = resolveGridCollisions(origin, 'a', { x: 4, y: 1, w: 4, h: 3 }, 12, constraints);
    const a = next.find((item) => item.id === 'a')!;
    const b = next.find((item) => item.id === 'b')!;
    const c = next.find((item) => item.id === 'c')!;

    expect(a).toMatchObject({ x: 4, y: 1, w: 4, h: 3 });
    expect(b.y).toBe(4);
    expect(c.y).toBe(7);
    assertNoOverlap(next);
  });

  it('rebounds displaced cards accurately when computing preview from drag origin snapshot', () => {
    const constraints = new Map<string, CardSizeConstraint>([
      ['a', { id: 'a', minW: 2, minH: 2 }],
      ['b', { id: 'b', minW: 2, minH: 2 }],
    ]);
    const origin: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 3, visible: true },
      { id: 'b', x: 4, y: 0, w: 4, h: 3, visible: true },
    ];

    const passingOverB = resolveGridCollisions(origin, 'a', { x: 4, y: 0 }, 12, constraints);
    expect(passingOverB.find((item) => item.id === 'b')!.y).toBe(3);

    const movedAway = resolveGridCollisions(origin, 'a', { x: 8, y: 4 }, 12, constraints);
    expect(movedAway.find((item) => item.id === 'b')).toMatchObject({ x: 4, y: 0, w: 4, h: 3 });
    assertNoOverlap(movedAway);
  });

  it('clamps bounds, minW/minH, and column limits for wide & compact grids', () => {
    const wideConstraint: CardSizeConstraint = { id: 'a', minW: 4, minH: 3, maxH: 10 };
    expect(
      clampCardRect({ id: 'a', x: 10, y: -5, w: 2, h: 1 }, WIDE_COLS, wideConstraint),
    ).toEqual({ id: 'a', x: 8, y: 0, w: 4, h: 3 });

    const compactConstraint: CardSizeConstraint = { id: 'a', minW: 5, minH: 2 };
    expect(
      clampCardRect({ id: 'a', x: 3, y: 2, w: 12, h: 30 }, COMPACT_COLS, compactConstraint),
    ).toEqual({ id: 'a', x: 0, y: 2, w: 4, h: 24 });
  });

  it('normalizes corrupted archives, removes unknown IDs, fills missing cards, and enforces allowHide', () => {
    const defaults = getDefaultPageRects('focus', 'wide');
    const constraints = getPageConstraints('focus', 'wide');
    const corrupted: CardGridRect[] = [
      { id: 'unknown:ghost', x: 0, y: 0, w: 4, h: 4, visible: true },
      { id: 'focus:timer', x: -3, y: -2, w: 1, h: 1, visible: false },
      { id: 'focus:music', x: 0, y: 0, w: 6, h: 4, visible: false },
      { id: 'focus:timer', x: 9, y: 9, w: 5, h: 5, visible: true }, // duplicate
    ];

    const normalized = normalizePageLayout(corrupted, defaults, WIDE_COLS, constraints, false);
    expect(normalized.map((x) => x.id)).toEqual(['focus:timer', 'focus:music', 'focus:guard']);
    expect(normalized.every((x) => x.visible === true)).toBe(true);
    expect(normalized[0].w).toBeGreaterThanOrEqual(constraints.get('focus:timer')!.minW);
    expect(normalized[0].h).toBeGreaterThanOrEqual(constraints.get('focus:timer')!.minH);
    assertNoOverlap(normalized);
  });

  it('migrates legacy dashboard visibility and showKpi settings smoothly', () => {
    const legacy: DashboardSettings = {
      showKpi: false,
      cards: [
        { id: 'builtin:focus', visible: true, span: 6, rows: 1 },
        { id: 'builtin:checkin', visible: false, span: 6, rows: 1 },
        { id: 'builtin:todos', visible: true, span: 6, rows: 2 },
        { id: 'builtin:notes', visible: false, span: 6, rows: 2 },
        { id: 'builtin:heatmap', visible: true, span: 12, rows: 1 },
      ],
    };

    const migrated = migrateLegacyDashboardLayout(legacy);
    for (const bp of ['wide', 'compact'] as const) {
      const byId = new Map(migrated[bp].map((c) => [c.id, c]));
      expect(byId.get('dashboard:focus')?.visible).toBe(true);
      expect(byId.get('dashboard:checkin')?.visible).toBe(false);
      expect(byId.get('dashboard:notes')?.visible).toBe(false);
      expect(byId.get('dashboard:kpi-focus')?.visible).toBe(false);
      expect(byId.get('dashboard:kpi-streak')?.visible).toBe(false);
      expect(byId.get('dashboard:todos')?.visible).toBe(true);
      expect(byId.get('dashboard:heatmap')?.visible).toBe(true);
    }

    const fullMap = normalizePageLayoutsMap(undefined, legacy);
    expect(fullMap.dashboard.wide.find((c) => c.id === 'dashboard:kpi-focus')?.visible).toBe(false);
    expect(fullMap.settings.wide).toHaveLength(4);
  });

  it('ignores hidden cards during collisions, resolves overlaps when restoring, and preserves filtered subsets', () => {
    const constraints = new Map<string, CardSizeConstraint>([
      ['a', { id: 'a', minW: 2, minH: 2 }],
      ['b', { id: 'b', minW: 2, minH: 2 }],
      ['c', { id: 'c', minW: 2, minH: 2 }],
    ]);
    const layout: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 3, visible: true },
      { id: 'b', x: 0, y: 0, w: 4, h: 3, visible: false },
      { id: 'c', x: 8, y: 0, w: 4, h: 3, visible: true },
    ];

    const moved = resolveGridCollisions(layout, 'a', { x: 0, y: 1 }, 12, constraints);
    expect(moved.find((x) => x.id === 'b')).toMatchObject({ x: 0, y: 0, visible: false });

    const restored = restoreCardVisible(moved, 'b', 12, constraints);
    expect(restored.find((x) => x.id === 'b')?.visible).toBe(true);
    assertNoOverlap(restored);

    const merged = mergeSubsetLayout(layout, [{ id: 'a', x: 2, y: 5, w: 4, h: 3, visible: true }]);
    expect(merged.find((x) => x.id === 'a')).toMatchObject({ x: 2, y: 5 });
    expect(merged.find((x) => x.id === 'c')).toMatchObject({ x: 8, y: 0 });
  });

  it('converts pixel metrics accurately and checks module card filtering', () => {
    const m = computeGridMetrics(1180, 12, 56, 16);
    const px = rectToPixels({ x: 0, y: 0, w: 4, h: 5 }, m);
    expect(px.left).toBe(0);
    expect(px.top).toBe(0);
    expect(px.height).toBe(5 * 56 + 4 * 16);
    expect(deltaPixelsToGrid(m.colWidth + 16, 56 + 16, m)).toEqual({ dCols: 1, dRows: 1 });
    expect(
      computeCanvasHeightPx([{ id: 'a', x: 0, y: 2, w: 4, h: 5, visible: true }], 4, 56, 16),
    ).toBe(11 * 56 + 10 * 16);

    expect(isPageCardEnabledByModules('dashboard', 'dashboard:kpi-focus', ['checkin'])).toBe(false);
    expect(isPageCardEnabledByModules('dashboard', 'dashboard:kpi-streak', ['checkin'])).toBe(true);
    expect(isPageCardEnabledByModules('todos', 'todos:list', [])).toBe(true);
  });
});
