import type {
  BuiltinToggleableModuleId,
  CardGridRect,
  DashboardCardId,
  DashboardSettings,
  EditablePageId,
  GridBreakpointKey,
  LayoutSnapOptions,
  PageGridLayout,
  PageLayoutsMap,
} from '../types/models';
import {
  COMPACT_REF_WIDTH,
  DEFAULT_LAYOUT_SNAP_OPTIONS,
  WIDE_REF_WIDTH,
  convertLegacyGridToFree,
  normalizeFreePageLayout,
  type CardPixelConstraint,
} from './freeLayoutEngine';

export interface PageCardSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  minW: number;
  minH: number;
  maxH?: number;
}

export interface PageCardDefinition {
  id: string;
  title: string;
  requiredModule?: BuiltinToggleableModuleId;
  wide: PageCardSpec;
  compact: PageCardSpec;
}

export interface PageLayoutDefinition {
  pageId: EditablePageId;
  label: string;
  allowHide: boolean;
  cards: PageCardDefinition[];
}

export const EDITABLE_PAGE_IDS: EditablePageId[] = [
  'dashboard',
  'focus',
  'todos',
  'notes',
  'checkin',
  'settings',
];

export const PAGE_LAYOUT_DEFINITIONS: Record<EditablePageId, PageLayoutDefinition> = {
  dashboard: {
    pageId: 'dashboard',
    label: '工作台首页',
    allowHide: true,
    cards: [
      {
        id: 'dashboard:focus',
        title: '专注与锁机速启',
        requiredModule: 'focus',
        wide: { x: 0, y: 0, w: 328, h: 336, minW: 240, minH: 230 },
        compact: { x: 0, y: 0, w: 358, h: 320, minW: 220, minH: 230 },
      },
      {
        id: 'dashboard:checkin',
        title: '今日打卡',
        requiredModule: 'checkin',
        wide: { x: 342, y: 0, w: 304, h: 194, minW: 210, minH: 170 },
        compact: { x: 0, y: 334, w: 358, h: 196, minW: 220, minH: 170 },
      },
      {
        id: 'dashboard:kpi-focus',
        title: '今日专注',
        requiredModule: 'focus',
        wide: { x: 342, y: 208, w: 145, h: 128, minW: 112, minH: 108 },
        compact: { x: 0, y: 544, w: 172, h: 124, minW: 120, minH: 104 },
      },
      {
        id: 'dashboard:kpi-streak',
        title: '连续打卡',
        requiredModule: 'checkin',
        wide: { x: 501, y: 208, w: 145, h: 128, minW: 112, minH: 108 },
        compact: { x: 186, y: 544, w: 172, h: 124, minW: 120, minH: 104 },
      },
      {
        id: 'dashboard:heatmap',
        title: '学习热力图',
        requiredModule: 'checkin',
        wide: { x: 0, y: 350, w: 646, h: 256, minW: 320, minH: 210 },
        compact: { x: 0, y: 682, w: 358, h: 248, minW: 240, minH: 210 },
      },
      {
        id: 'dashboard:todos',
        title: '今日待办',
        requiredModule: 'todos',
        wide: { x: 660, y: 0, w: 300, h: 392, minW: 210, minH: 220 },
        compact: { x: 0, y: 944, w: 358, h: 330, minW: 220, minH: 210 },
      },
      {
        id: 'dashboard:notes',
        title: '知识笔记',
        requiredModule: 'notes',
        wide: { x: 660, y: 406, w: 300, h: 200, minW: 210, minH: 168 },
        compact: { x: 0, y: 1288, w: 358, h: 240, minW: 220, minH: 168 },
      },
    ],
  },
  focus: {
    pageId: 'focus',
    label: '沉浸自习室',
    allowHide: false,
    cards: [
      {
        id: 'focus:timer',
        title: '专注计时器',
        wide: { x: 0, y: 0, w: 558, h: 476, minW: 320, minH: 340 },
        compact: { x: 0, y: 0, w: 358, h: 470, minW: 240, minH: 320 },
      },
      {
        id: 'focus:music',
        title: '学习背景音乐',
        wide: { x: 0, y: 490, w: 558, h: 266, minW: 260, minH: 190 },
        compact: { x: 0, y: 484, w: 358, h: 264, minW: 240, minH: 190 },
      },
      {
        id: 'focus:guard',
        title: '专注守护与锁机',
        wide: { x: 572, y: 0, w: 388, h: 756, minW: 260, minH: 340 },
        compact: { x: 0, y: 762, w: 358, h: 520, minW: 240, minH: 300 },
      },
    ],
  },
  todos: {
    pageId: 'todos',
    label: '待办与科目',
    allowHide: false,
    cards: [
      {
        id: 'todos:composer',
        title: '新增待办',
        wide: { x: 0, y: 0, w: 960, h: 168, minW: 320, minH: 140 },
        compact: { x: 0, y: 0, w: 358, h: 224, minW: 240, minH: 160 },
      },
      {
        id: 'todos:list',
        title: '筛选与待办列表',
        wide: { x: 0, y: 182, w: 960, h: 540, minW: 320, minH: 260 },
        compact: { x: 0, y: 238, w: 358, h: 520, minW: 240, minH: 260 },
      },
    ],
  },
  notes: {
    pageId: 'notes',
    label: '知识笔记',
    allowHide: false,
    cards: [
      {
        id: 'notes:list',
        title: '笔记目录列表',
        wide: { x: 0, y: 0, w: 250, h: 720, minW: 200, minH: 240 },
        compact: { x: 0, y: 0, w: 358, h: 252, minW: 220, minH: 200 },
      },
      {
        id: 'notes:editor',
        title: '双链 Markdown 编辑与预览',
        wide: { x: 264, y: 0, w: 696, h: 720, minW: 360, minH: 360 },
        compact: { x: 0, y: 266, w: 358, h: 580, minW: 240, minH: 340 },
      },
    ],
  },
  checkin: {
    pageId: 'checkin',
    label: '打卡热力图',
    allowHide: false,
    cards: [
      {
        id: 'checkin:today',
        title: '今日打卡',
        wide: { x: 0, y: 0, w: 394, h: 520, minW: 260, minH: 340 },
        compact: { x: 0, y: 0, w: 358, h: 460, minW: 240, minH: 320 },
      },
      {
        id: 'checkin:history',
        title: '学习热力图与近期记录',
        wide: { x: 408, y: 0, w: 552, h: 520, minW: 320, minH: 340 },
        compact: { x: 0, y: 474, w: 358, h: 520, minW: 240, minH: 320 },
      },
    ],
  },
  settings: {
    pageId: 'settings',
    label: '设置与定制',
    allowHide: false,
    cards: [
      {
        id: 'settings:modules',
        title: '模块开关与排序',
        wide: { x: 0, y: 0, w: 960, h: 300, minW: 300, minH: 210 },
        compact: { x: 0, y: 0, w: 358, h: 310, minW: 240, minH: 210 },
      },
      {
        id: 'settings:theme',
        title: '主题与全局壁纸',
        wide: { x: 0, y: 314, w: 960, h: 468, minW: 340, minH: 280 },
        compact: { x: 0, y: 324, w: 358, h: 510, minW: 240, minH: 280 },
      },
      {
        id: 'settings:focus',
        title: '专注与锁机配置',
        wide: { x: 0, y: 796, w: 960, h: 360, minW: 300, minH: 250 },
        compact: { x: 0, y: 848, w: 358, h: 410, minW: 240, minH: 250 },
      },
      {
        id: 'settings:backup',
        title: '数据与备份',
        wide: { x: 0, y: 1170, w: 960, h: 310, minW: 300, minH: 220 },
        compact: { x: 0, y: 1272, w: 358, h: 360, minW: 240, minH: 220 },
      },
    ],
  },
};

const LEGACY_CARD_ID_MAP: Record<DashboardCardId, string> = {
  'builtin:focus': 'dashboard:focus',
  'builtin:checkin': 'dashboard:checkin',
  'builtin:heatmap': 'dashboard:heatmap',
  'builtin:todos': 'dashboard:todos',
  'builtin:notes': 'dashboard:notes',
};

export function getDefaultRefWidth(bp: GridBreakpointKey): number {
  return bp === 'wide' ? WIDE_REF_WIDTH : COMPACT_REF_WIDTH;
}

export function getPageConstraints(
  pageId: EditablePageId,
  bp: GridBreakpointKey,
): Map<string, CardPixelConstraint> {
  const def = PAGE_LAYOUT_DEFINITIONS[pageId];
  const map = new Map<string, CardPixelConstraint>();
  for (const card of def.cards) {
    const spec = card[bp];
    map.set(card.id, {
      id: card.id,
      minW: spec.minW,
      minH: spec.minH,
      maxH: spec.maxH,
    });
  }
  return map;
}

export function getDefaultPageRects(
  pageId: EditablePageId,
  bp: GridBreakpointKey,
): CardGridRect[] {
  const def = PAGE_LAYOUT_DEFINITIONS[pageId];
  return def.cards.map((card, idx) => {
    const spec = card[bp];
    return {
      id: card.id,
      x: spec.x,
      y: spec.y,
      w: spec.w,
      h: spec.h,
      visible: true,
      z: idx,
    };
  });
}

export function createDefaultPageLayouts(): Record<EditablePageId, PageGridLayout> {
  const out = {} as Record<EditablePageId, PageGridLayout>;
  for (const pageId of EDITABLE_PAGE_IDS) {
    out[pageId] = {
      mode: 'free',
      wideRefWidth: WIDE_REF_WIDTH,
      compactRefWidth: COMPACT_REF_WIDTH,
      wide: getDefaultPageRects(pageId, 'wide'),
      compact: getDefaultPageRects(pageId, 'compact'),
    };
  }
  return out;
}

export function migrateLegacyDashboardLayout(legacy?: DashboardSettings): PageGridLayout {
  const visibilityById = new Map<string, boolean>();
  if (legacy) {
    for (const card of legacy.cards ?? []) {
      const mapped = LEGACY_CARD_ID_MAP[card.id];
      if (mapped) visibilityById.set(mapped, Boolean(card.visible));
    }
    if (legacy.showKpi === false) {
      visibilityById.set('dashboard:kpi-focus', false);
      visibilityById.set('dashboard:kpi-streak', false);
    }
  }

  const applyVisibility = (bp: GridBreakpointKey) =>
    getDefaultPageRects('dashboard', bp).map((rect) => ({
      ...rect,
      visible: visibilityById.get(rect.id) ?? true,
    }));

  return {
    mode: 'free',
    wideRefWidth: WIDE_REF_WIDTH,
    compactRefWidth: COMPACT_REF_WIDTH,
    wide: applyVisibility('wide'),
    compact: applyVisibility('compact'),
  };
}

function normalizeBranchItems(
  pageRaw: PageGridLayout | undefined,
  pageId: EditablePageId,
  bp: GridBreakpointKey,
  legacyDashboard: DashboardSettings | undefined,
  snapOpts: LayoutSnapOptions,
): { rects: CardGridRect[]; refWidth: number } {
  const def = PAGE_LAYOUT_DEFINITIONS[pageId];
  const defaultRefW = getDefaultRefWidth(bp);
  const rawList = pageRaw?.[bp];

  let source: CardGridRect[] | undefined;
  let refWidth = defaultRefW;

  if (!pageRaw) {
    source =
      pageId === 'dashboard' ? migrateLegacyDashboardLayout(legacyDashboard)[bp] : undefined;
  } else if (pageRaw.mode !== 'free' && Array.isArray(rawList)) {
    // 兼容 v0.8.0 离散 12/4 列整数网格数据，仅转换一次并标记 mode: 'free'
    source = convertLegacyGridToFree(rawList, bp);
    refWidth = defaultRefW;
  } else {
    source = rawList;
    const savedRef = bp === 'wide' ? pageRaw.wideRefWidth : pageRaw.compactRefWidth;
    if (typeof savedRef === 'number' && Number.isFinite(savedRef) && savedRef >= 200) {
      refWidth = savedRef;
    }
  }

  const rects = normalizeFreePageLayout(
    source,
    getDefaultPageRects(pageId, bp),
    refWidth,
    getPageConstraints(pageId, bp),
    def.allowHide,
    snapOpts.gapPx,
    snapOpts.allowOverlap,
  );
  return { rects, refWidth };
}

export function normalizePageLayoutsMap(
  raw?: PageLayoutsMap,
  legacyDashboard?: DashboardSettings,
  snapOpts: LayoutSnapOptions = DEFAULT_LAYOUT_SNAP_OPTIONS,
): Record<EditablePageId, PageGridLayout> {
  const result = {} as Record<EditablePageId, PageGridLayout>;

  for (const pageId of EDITABLE_PAGE_IDS) {
    const pageRaw = raw?.[pageId];
    const wide = normalizeBranchItems(pageRaw, pageId, 'wide', legacyDashboard, snapOpts);
    const compact = normalizeBranchItems(pageRaw, pageId, 'compact', legacyDashboard, snapOpts);
    result[pageId] = {
      mode: 'free',
      wideRefWidth: wide.refWidth,
      compactRefWidth: compact.refWidth,
      wide: wide.rects,
      compact: compact.rects,
    };
  }

  return result;
}

export function getResolvedPageLayout(
  pageLayouts: PageLayoutsMap | undefined,
  pageId: EditablePageId,
  bp: GridBreakpointKey,
  legacyDashboard: DashboardSettings | undefined,
  snapOpts: LayoutSnapOptions = DEFAULT_LAYOUT_SNAP_OPTIONS,
): { rects: CardGridRect[]; refWidth: number } {
  return normalizeBranchItems(pageLayouts?.[pageId], pageId, bp, legacyDashboard, snapOpts);
}

export function isPageCardEnabledByModules(
  pageId: EditablePageId,
  cardId: string,
  enabledModules: BuiltinToggleableModuleId[],
): boolean {
  const card = PAGE_LAYOUT_DEFINITIONS[pageId].cards.find((c) => c.id === cardId);
  if (!card?.requiredModule) return true;
  return enabledModules.includes(card.requiredModule);
}
