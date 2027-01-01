import { describe, expect, it } from 'vitest';
import type { CardGridRect, DashboardSettings, PageLayoutsMap } from '../types/models';
import {
  COMPACT_REF_WIDTH,
  DEFAULT_GAP_PX,
  WIDE_REF_WIDTH,
  boxesOverlap,
  bringCardToFront,
  findNearestFreeSpot,
  projectLayoutToWidth,
  pullApartOverlaps,
  restoreCardVisible,
  snapMoveRect,
  snapResizeRect,
  type CardPixelConstraint,
} from './freeLayoutEngine';
import {
  EDITABLE_PAGE_IDS,
  PAGE_LAYOUT_DEFINITIONS,
  getDefaultPageRects,
  getDefaultRefWidth,
  getPageConstraints,
  normalizePageLayoutsMap,
} from './pageLayouts';

function assertNoOverlap(items: CardGridRect[], gap = DEFAULT_GAP_PX) {
  const visible = items.filter((item) => item.visible !== false);
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      expect(
        boxesOverlap(visible[i], visible[j], gap),
        `Overlap detected between ${visible[i].id} and ${visible[j].id}`,
      ).toBe(false);
    }
  }
}

const BASE_OPTS = {
  snapEnabled: true,
  guideLines: true,
  allowOverlap: false,
  gapPx: DEFAULT_GAP_PX,
  snapDist: 10,
};

describe('PecoFence-style freeLayoutEngine & pageLayouts', () => {
  it('defines valid non-overlapping default pixel layouts for all 6 pages across wide & compact', () => {
    for (const pageId of EDITABLE_PAGE_IDS) {
      const def = PAGE_LAYOUT_DEFINITIONS[pageId];
      for (const bp of ['wide', 'compact'] as const) {
        const refW = getDefaultRefWidth(bp);
        const rects = getDefaultPageRects(pageId, bp);
        const constraints = getPageConstraints(pageId, bp);

        expect(rects.length).toBe(def.cards.length);
        for (const r of rects) {
          const c = constraints.get(r.id)!;
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.w).toBeGreaterThanOrEqual(c.minW);
          expect(r.h).toBeGreaterThanOrEqual(c.minH);
          expect(r.x + r.w).toBeLessThanOrEqual(refW);
        }
        assertNoOverlap(rects);
      }
    }
  });

  it('snaps dragged card edges to gap, level alignment, and canvas center with guide lines', () => {
    const anchor: CardGridRect = { id: 'a', x: 100, y: 100, w: 200, h: 150, visible: true };
    // Near right edge + gap (314) and top aligned (100)
    const snapped = snapMoveRect(
      { id: 'b', x: 320, y: 106, w: 200, h: 120, visible: true },
      [anchor],
      960,
      800,
      BASE_OPTS,
    );
    expect(snapped.rect.x).toBe(314);
    expect(snapped.rect.y).toBe(100);
    expect(snapped.landingOutline).toBeNull();
    expect(snapped.guides.some((g) => !g.vertical && g.at === 100)).toBe(true);

    // Alt pressed disables magnetic snap, while exact manual alignment still shows guide line
    const altFree = snapMoveRect(
      { id: 'b', x: 320, y: 100, w: 200, h: 120, visible: true },
      [anchor],
      960,
      800,
      { ...BASE_OPTS, altPressed: true },
    );
    expect(altFree.rect.x).toBe(320);
    expect(altFree.guides.some((g) => !g.vertical && g.at === 100)).toBe(true);

    // Horizontal center snap
    const centered = snapMoveRect(
      { id: 'b', x: 385, y: 400, w: 200, h: 120, visible: true },
      [anchor],
      960,
      800,
      BASE_OPTS,
    );
    expect(centered.rect.x).toBe(380);
    expect(centered.guides.some((g) => g.kind === 'center' && g.at === 480)).toBe(true);
  });

  it('keeps neighbors stationary on overlap drag and previews nearest Euclidean free spot', () => {
    const other: CardGridRect = { id: 'a', x: 100, y: 100, w: 300, h: 300, visible: true };
    const overlapping = snapMoveRect(
      { id: 'b', x: 340, y: 140, w: 200, h: 150, visible: true },
      [other],
      960,
      800,
      BASE_OPTS,
    );
    expect(overlapping.landingOutline).not.toBeNull();
    expect(overlapping.landingOutline?.x).toBe(414);
    expect(overlapping.landingOutline?.y).toBe(140);
    expect(overlapping.guides).toHaveLength(0);
    expect(other).toMatchObject({ x: 100, y: 100 });

    // With allowOverlap enabled, drops directly in place with no landing outline
    const allowed = snapMoveRect(
      { id: 'b', x: 340, y: 140, w: 200, h: 150, visible: true },
      [other],
      960,
      800,
      { ...BASE_OPTS, allowOverlap: true },
    );
    expect(allowed.landingOutline).toBeNull();
    expect(allowed.rect).toMatchObject({ x: 340, y: 140 });
  });

  it('anchors opposite edge on 8-way resize and stops gap-short of neighbours', () => {
    const origin: CardGridRect = { id: 'a', x: 200, y: 200, w: 200, h: 150, visible: true };
    const rightNeighbor: CardGridRect = { id: 'r', x: 460, y: 200, w: 200, h: 150, visible: true };
    const leftNeighbor: CardGridRect = { id: 'l', x: 40, y: 200, w: 100, h: 150, visible: true };
    const constraint: CardPixelConstraint = { id: 'a', minW: 120, minH: 100 };

    // Resizing right stops at 460 - 14 = 446
    const growRight = snapResizeRect(
      origin,
      'e',
      200,
      0,
      [rightNeighbor, leftNeighbor],
      960,
      constraint,
      BASE_OPTS,
    );
    expect(growRight.rect.x).toBe(200);
    expect(growRight.rect.x + growRight.rect.w).toBe(446);

    // Resizing left anchors right edge at 400 and stops at 140 + 14 = 154
    const growLeft = snapResizeRect(
      origin,
      'w',
      -150,
      0,
      [rightNeighbor, leftNeighbor],
      960,
      constraint,
      BASE_OPTS,
    );
    expect(growLeft.rect.x + growLeft.rect.w).toBe(400);
    expect(growLeft.rect.x).toBe(154);

    // Resizing nw shrinks down to minW/minH while keeping bottom-right anchored at (400, 350)
    const shrinkNw = snapResizeRect(origin, 'nw', 300, 300, [], 960, constraint, BASE_OPTS);
    expect(shrinkNw.rect.x + shrinkNw.rect.w).toBe(400);
    expect(shrinkNw.rect.y + shrinkNw.rect.h).toBe(350);
    expect(shrinkNw.rect.w).toBe(120);
    expect(shrinkNw.rect.h).toBe(100);
  });

  it('projects layouts proportionally without mutating source and pulls overlaps apart', () => {
    const rects: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 470, h: 200, visible: true },
      { id: 'b', x: 484, y: 0, w: 476, h: 200, visible: true },
    ];
    const constraints = new Map<string, CardPixelConstraint>([
      ['a', { id: 'a', minW: 260, minH: 120 }],
      ['b', { id: 'b', minW: 260, minH: 120 }],
    ]);
    const narrow = projectLayoutToWidth(rects, WIDE_REF_WIDTH, 620, constraints, DEFAULT_GAP_PX, false);
    assertNoOverlap(narrow);
    expect(rects[0].w).toBe(470);

    const stacked = pullApartOverlaps(
      [
        { id: 'big', x: 0, y: 0, w: 300, h: 240, visible: true },
        { id: 'small', x: 20, y: 20, w: 120, h: 100, visible: true },
      ],
      600,
      DEFAULT_GAP_PX,
    );
    expect(stacked.find((r) => r.id === 'big')).toMatchObject({ x: 0, y: 0 });
    assertNoOverlap(stacked);
  });

  it('migrates both v0.7.0 legacy dashboard settings and v0.8.0 discrete grid layouts', () => {
    const legacyDash: DashboardSettings = {
      showKpi: false,
      cards: [
        { id: 'builtin:focus', visible: true, span: 6, rows: 1 },
        { id: 'builtin:checkin', visible: true, span: 6, rows: 1 },
        { id: 'builtin:todos', visible: true, span: 6, rows: 2 },
        { id: 'builtin:notes', visible: false, span: 6, rows: 2 },
        { id: 'builtin:heatmap', visible: true, span: 12, rows: 1 },
      ],
    };
    const fromV7 = normalizePageLayoutsMap(undefined, legacyDash);
    expect(fromV7.dashboard.mode).toBe('free');
    expect(fromV7.dashboard.wide.find((c) => c.id === 'dashboard:kpi-focus')?.visible).toBe(false);
    expect(fromV7.dashboard.wide.find((c) => c.id === 'dashboard:notes')?.visible).toBe(false);
    assertNoOverlap(fromV7.dashboard.wide);

    const v8Grid: PageLayoutsMap = {
      todos: {
        wide: [
          { id: 'todos:composer', x: 0, y: 0, w: 12, h: 3, visible: true },
          { id: 'todos:list', x: 0, y: 3, w: 12, h: 8, visible: true },
        ],
        compact: [
          { id: 'todos:composer', x: 0, y: 0, w: 4, h: 4, visible: true },
          { id: 'todos:list', x: 0, y: 4, w: 4, h: 8, visible: true },
        ],
      },
    };
    const fromV8 = normalizePageLayoutsMap(v8Grid, legacyDash);
    expect(fromV8.todos.mode).toBe('free');
    expect(fromV8.todos.wide[0].w).toBeGreaterThan(800);
    expect(fromV8.todos.compact[0].w).toBeLessThanOrEqual(COMPACT_REF_WIDTH);
    assertNoOverlap(fromV8.todos.wide);
    assertNoOverlap(fromV8.todos.compact);
  });

  it('brings cards to front and restores hidden cards to a non-overlapping spot', () => {
    const rects: CardGridRect[] = [
      { id: 'a', x: 0, y: 0, w: 200, h: 150, visible: true, z: 1 },
      { id: 'b', x: 0, y: 0, w: 200, h: 150, visible: false, z: 0 },
    ];
    const raised = bringCardToFront(rects, 'b');
    expect(raised.find((r) => r.id === 'b')?.z).toBe(2);

    const restored = restoreCardVisible(rects, 'b', 960, DEFAULT_GAP_PX, false);
    expect(restored.find((r) => r.id === 'b')?.visible).toBe(true);
    assertNoOverlap(restored);

    const spot = findNearestFreeSpot(
      { id: 'b', x: 0, y: 0, w: 200, h: 150 },
      [rects[0]],
      960,
      DEFAULT_GAP_PX,
    );
    expect(spot).not.toBeNull();
  });
});
