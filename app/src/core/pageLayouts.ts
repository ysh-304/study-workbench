import type {
  BuiltinToggleableModuleId,
  CardGridRect,
  DashboardCardId,
  DashboardSettings,
  EditablePageId,
  GridBreakpointKey,
  PageGridLayout,
  PageLayoutsMap,
} from '../types/models';
import {
  getColsForBreakpoint,
  normalizePageLayout,
  type CardSizeConstraint,
} from './cardGridEngine';

export interface PageCardDefinition {
  id: string;
  title: string;
  requiredModule?: BuiltinToggleableModuleId;
  wide: { x: number; y: number; w: number; h: number; minW: number; minH: number; maxH?: number };
  compact: { x: number; y: number; w: number; h: number; minW: number; minH: number; maxH?: number };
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
        wide: { x: 0, y: 0, w: 4, h: 5, minW: 4, minH: 4 },
        compact: { x: 0, y: 0, w: 4, h: 5, minW: 4, minH: 4 },
      },
      {
        id: 'dashboard:checkin',
        title: '今日打卡',
        requiredModule: 'checkin',
        wide: { x: 4, y: 0, w: 4, h: 3, minW: 3, minH: 3 },
        compact: { x: 0, y: 5, w: 4, h: 3, minW: 4, minH: 3 },
      },
      {
        id: 'dashboard:kpi-focus',
        title: '今日专注',
        requiredModule: 'focus',
        wide: { x: 4, y: 3, w: 2, h: 2, minW: 2, minH: 2 },
        compact: { x: 0, y: 8, w: 2, h: 2, minW: 2, minH: 2 },
      },
      {
        id: 'dashboard:kpi-streak',
        title: '连续打卡',
        requiredModule: 'checkin',
        wide: { x: 6, y: 3, w: 2, h: 2, minW: 2, minH: 2 },
        compact: { x: 2, y: 8, w: 2, h: 2, minW: 2, minH: 2 },
      },
      {
        id: 'dashboard:heatmap',
        title: '学习热力图',
        requiredModule: 'checkin',
        wide: { x: 0, y: 5, w: 8, h: 4, minW: 5, minH: 4 },
        compact: { x: 0, y: 10, w: 4, h: 4, minW: 4, minH: 4 },
      },
      {
        id: 'dashboard:todos',
        title: '今日待办',
        requiredModule: 'todos',
        wide: { x: 8, y: 0, w: 4, h: 6, minW: 3, minH: 4 },
        compact: { x: 0, y: 14, w: 4, h: 5, minW: 4, minH: 4 },
      },
      {
        id: 'dashboard:notes',
        title: '知识笔记',
        requiredModule: 'notes',
        wide: { x: 8, y: 6, w: 4, h: 3, minW: 3, minH: 3 },
        compact: { x: 0, y: 19, w: 4, h: 4, minW: 4, minH: 3 },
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
        wide: { x: 0, y: 0, w: 7, h: 7, minW: 5, minH: 6 },
        compact: { x: 0, y: 0, w: 4, h: 7, minW: 4, minH: 6 },
      },
      {
        id: 'focus:music',
        title: '学习背景音乐',
        wide: { x: 0, y: 7, w: 7, h: 4, minW: 4, minH: 3 },
        compact: { x: 0, y: 7, w: 4, h: 4, minW: 4, minH: 3 },
      },
      {
        id: 'focus:guard',
        title: '专注守护与锁机',
        wide: { x: 7, y: 0, w: 5, h: 11, minW: 4, minH: 6 },
        compact: { x: 0, y: 11, w: 4, h: 8, minW: 4, minH: 6 },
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
        wide: { x: 0, y: 0, w: 12, h: 3, minW: 5, minH: 3 },
        compact: { x: 0, y: 0, w: 4, h: 4, minW: 4, minH: 3 },
      },
      {
        id: 'todos:list',
        title: '筛选与待办列表',
        wide: { x: 0, y: 3, w: 12, h: 8, minW: 5, minH: 5 },
        compact: { x: 0, y: 4, w: 4, h: 8, minW: 4, minH: 5 },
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
        wide: { x: 0, y: 0, w: 3, h: 11, minW: 3, minH: 5 },
        compact: { x: 0, y: 0, w: 4, h: 4, minW: 4, minH: 4 },
      },
      {
        id: 'notes:editor',
        title: '双链 Markdown 编辑与预览',
        wide: { x: 3, y: 0, w: 9, h: 11, minW: 6, minH: 7 },
        compact: { x: 0, y: 4, w: 4, h: 9, minW: 4, minH: 6 },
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
        wide: { x: 0, y: 0, w: 5, h: 8, minW: 4, minH: 6 },
        compact: { x: 0, y: 0, w: 4, h: 7, minW: 4, minH: 6 },
      },
      {
        id: 'checkin:history',
        title: '学习热力图与近期记录',
        wide: { x: 5, y: 0, w: 7, h: 8, minW: 5, minH: 6 },
        compact: { x: 0, y: 7, w: 4, h: 8, minW: 4, minH: 6 },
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
        wide: { x: 0, y: 0, w: 12, h: 5, minW: 5, minH: 4 },
        compact: { x: 0, y: 0, w: 4, h: 5, minW: 4, minH: 4 },
      },
      {
        id: 'settings:theme',
        title: '主题与全局壁纸',
        wide: { x: 0, y: 5, w: 12, h: 7, minW: 6, minH: 5 },
        compact: { x: 0, y: 5, w: 4, h: 8, minW: 4, minH: 5 },
      },
      {
        id: 'settings:focus',
        title: '专注与锁机配置',
        wide: { x: 0, y: 12, w: 12, h: 7, minW: 5, minH: 5 },
        compact: { x: 0, y: 13, w: 4, h: 7, minW: 4, minH: 5 },
      },
      {
        id: 'settings:backup',
        title: '数据与备份',
        wide: { x: 0, y: 19, w: 12, h: 5, minW: 5, minH: 4 },
        compact: { x: 0, y: 20, w: 4, h: 6, minW: 4, minH: 4 },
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

export function getPageDefinition(pageId: EditablePageId): PageLayoutDefinition {
  return PAGE_LAYOUT_DEFINITIONS[pageId];
}

export function getPageConstraints(
  pageId: EditablePageId,
  bp: GridBreakpointKey,
): Map<string, CardSizeConstraint> {
  const def = PAGE_LAYOUT_DEFINITIONS[pageId];
  const map = new Map<string, CardSizeConstraint>();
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
  return def.cards.map((card) => {
    const spec = card[bp];
    return {
      id: card.id,
      x: spec.x,
      y: spec.y,
      w: spec.w,
      h: spec.h,
      visible: true,
    };
  });
}

export function createDefaultPageLayouts(): Record<EditablePageId, PageGridLayout> {
  return {
    dashboard: {
      wide: getDefaultPageRects('dashboard', 'wide'),
      compact: getDefaultPageRects('dashboard', 'compact'),
    },
    focus: {
      wide: getDefaultPageRects('focus', 'wide'),
      compact: getDefaultPageRects('focus', 'compact'),
    },
    todos: {
      wide: getDefaultPageRects('todos', 'wide'),
      compact: getDefaultPageRects('todos', 'compact'),
    },
    notes: {
      wide: getDefaultPageRects('notes', 'wide'),
      compact: getDefaultPageRects('notes', 'compact'),
    },
    checkin: {
      wide: getDefaultPageRects('checkin', 'wide'),
      compact: getDefaultPageRects('checkin', 'compact'),
    },
    settings: {
      wide: getDefaultPageRects('settings', 'wide'),
      compact: getDefaultPageRects('settings', 'compact'),
    },
  };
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
    wide: applyVisibility('wide'),
    compact: applyVisibility('compact'),
  };
}

export function normalizePageLayoutsMap(
  raw?: PageLayoutsMap,
  legacyDashboard?: DashboardSettings,
): Record<EditablePageId, PageGridLayout> {
  const result = {} as Record<EditablePageId, PageGridLayout>;

  for (const pageId of EDITABLE_PAGE_IDS) {
    const def = PAGE_LAYOUT_DEFINITIONS[pageId];
    const pageRaw = raw?.[pageId];
    const fallbackLayout =
      pageId === 'dashboard' && !pageRaw ? migrateLegacyDashboardLayout(legacyDashboard) : undefined;

    result[pageId] = {
      wide: normalizePageLayout(
        pageRaw?.wide ?? fallbackLayout?.wide,
        getDefaultPageRects(pageId, 'wide'),
        getColsForBreakpoint('wide'),
        getPageConstraints(pageId, 'wide'),
        def.allowHide,
      ),
      compact: normalizePageLayout(
        pageRaw?.compact ?? fallbackLayout?.compact,
        getDefaultPageRects(pageId, 'compact'),
        getColsForBreakpoint('compact'),
        getPageConstraints(pageId, 'compact'),
        def.allowHide,
      ),
    };
  }

  return result;
}

export function getResolvedPageRects(
  pageLayouts: PageLayoutsMap | undefined,
  pageId: EditablePageId,
  bp: GridBreakpointKey,
  legacyDashboard?: DashboardSettings,
): CardGridRect[] {
  const def = PAGE_LAYOUT_DEFINITIONS[pageId];
  const rawList = pageLayouts?.[pageId]?.[bp];
  const source =
    rawList ?? (pageId === 'dashboard' ? migrateLegacyDashboardLayout(legacyDashboard)[bp] : undefined);
  return normalizePageLayout(
    source,
    getDefaultPageRects(pageId, bp),
    getColsForBreakpoint(bp),
    getPageConstraints(pageId, bp),
    def.allowHide,
  );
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

export function getPageCardTitleMap(pageId: EditablePageId): Map<string, string> {
  return new Map(PAGE_LAYOUT_DEFINITIONS[pageId].cards.map((c) => [c.id, c.title]));
}
