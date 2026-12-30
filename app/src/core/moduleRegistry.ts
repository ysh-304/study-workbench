import {
  CalendarCheck,
  CheckSquare,
  FileText,
  Home,
  Settings,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import { DEFAULT_DASHBOARD_CARDS } from '../db/defaults';
import type {
  BuiltinToggleableModuleId,
  DashboardCardConfig,
  DashboardCardId,
  ModuleId,
} from '../types/models';

export interface WorkbenchModuleDescriptor {
  id: ModuleId;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  iconColorClass?: string;
  toggleable?: boolean;
}

export const WORKBENCH_MODULES: WorkbenchModuleDescriptor[] = [
  { id: 'dashboard', label: '工作台首页', shortLabel: '首页', icon: Home, iconColorClass: 'text-blue-600 dark:text-blue-400' },
  { id: 'focus', label: '沉浸自习室', shortLabel: '自习室', icon: Timer, iconColorClass: 'text-amber-500 dark:text-amber-400', toggleable: true },
  { id: 'todos', label: '待办与科目', shortLabel: '待办', icon: CheckSquare, iconColorClass: 'text-emerald-500 dark:text-emerald-400', toggleable: true },
  { id: 'notes', label: '知识笔记', shortLabel: '笔记', icon: FileText, iconColorClass: 'text-violet-500 dark:text-violet-400', toggleable: true },
  { id: 'checkin', label: '打卡热力图', shortLabel: '打卡', icon: CalendarCheck, iconColorClass: 'text-rose-500 dark:text-rose-400', toggleable: true },
  { id: 'settings', label: '设置与定制', shortLabel: '设置', icon: Settings, iconColorClass: 'text-slate-500 dark:text-slate-400' },
];

export const TOGGLEABLE_MODULE_IDS: BuiltinToggleableModuleId[] = [
  'focus',
  'todos',
  'notes',
  'checkin',
];

export const DASHBOARD_CARD_LABELS: Record<DashboardCardId, string> = {
  'builtin:focus': '专注与锁机速启',
  'builtin:checkin': '今日打卡',
  'builtin:todos': '待办清单',
  'builtin:notes': '最近笔记',
  'builtin:heatmap': '学习热力图',
};

const CARD_REQUIRED_MODULE: Record<DashboardCardId, BuiltinToggleableModuleId> = {
  'builtin:focus': 'focus',
  'builtin:checkin': 'checkin',
  'builtin:todos': 'todos',
  'builtin:notes': 'notes',
  'builtin:heatmap': 'checkin',
};

export function getModuleById(id: ModuleId): WorkbenchModuleDescriptor {
  return WORKBENCH_MODULES.find((m) => m.id === id) ?? WORKBENCH_MODULES[0];
}

export function getOrderedEnabledModules(
  enabledIds: BuiltinToggleableModuleId[],
): WorkbenchModuleDescriptor[] {
  const byId = new Map(WORKBENCH_MODULES.map((m) => [m.id, m]));
  const result: WorkbenchModuleDescriptor[] = [];
  const seen = new Set<string>();
  for (const id of enabledIds) {
    if (seen.has(id)) continue;
    const found = byId.get(id);
    if (found?.toggleable) {
      seen.add(id);
      result.push(found);
    }
  }
  return result;
}

export function toggleModuleEnabled(
  enabledIds: BuiltinToggleableModuleId[],
  targetId: BuiltinToggleableModuleId,
): BuiltinToggleableModuleId[] {
  if (enabledIds.includes(targetId)) {
    return enabledIds.filter((id) => id !== targetId);
  }
  return [...enabledIds, targetId];
}

export function moveModuleOrder(
  enabledIds: BuiltinToggleableModuleId[],
  targetId: BuiltinToggleableModuleId,
  direction: 'up' | 'down',
): BuiltinToggleableModuleId[] {
  const idx = enabledIds.indexOf(targetId);
  if (idx < 0) return enabledIds;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= enabledIds.length) return enabledIds;
  const next = [...enabledIds];
  [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
  return next;
}

export function normalizeDashboardCards(cards?: DashboardCardConfig[]): DashboardCardConfig[] {
  const validIds = new Set<DashboardCardId>(DEFAULT_DASHBOARD_CARDS.map((c) => c.id));
  const out: DashboardCardConfig[] = [];
  const seen = new Set<DashboardCardId>();

  for (const card of cards ?? []) {
    if (!validIds.has(card.id) || seen.has(card.id)) continue;
    seen.add(card.id);
    out.push({
      id: card.id,
      visible: Boolean(card.visible),
      span: card.span === 12 ? 12 : 6,
      rows: card.rows === 2 ? 2 : 1,
    });
  }

  for (const fallback of DEFAULT_DASHBOARD_CARDS) {
    if (!seen.has(fallback.id)) {
      out.push({ ...fallback });
    }
  }
  return out;
}

export function filterVisibleCardsByModules(
  cards: DashboardCardConfig[],
  enabledModules: BuiltinToggleableModuleId[],
): DashboardCardConfig[] {
  const enabledSet = new Set(enabledModules);
  return normalizeDashboardCards(cards).filter(
    (card) => card.visible && enabledSet.has(CARD_REQUIRED_MODULE[card.id]),
  );
}

export function isCardModuleEnabled(
  cardId: DashboardCardId,
  enabledModules: BuiltinToggleableModuleId[],
): boolean {
  return enabledModules.includes(CARD_REQUIRED_MODULE[cardId]);
}

export function moveDashboardCard(
  cards: DashboardCardConfig[],
  cardId: DashboardCardId,
  direction: 'up' | 'down',
): DashboardCardConfig[] {
  const list = normalizeDashboardCards(cards);
  const idx = list.findIndex((c) => c.id === cardId);
  if (idx < 0) return list;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= list.length) return list;
  [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
  return list;
}

export function reorderDashboardCards(
  cards: DashboardCardConfig[],
  fromId: DashboardCardId,
  toId: DashboardCardId,
): DashboardCardConfig[] {
  if (fromId === toId) return cards;
  const list = normalizeDashboardCards(cards);
  const fromIdx = list.findIndex((c) => c.id === fromId);
  const toIdx = list.findIndex((c) => c.id === toId);
  if (fromIdx < 0 || toIdx < 0) return list;
  const [moved] = list.splice(fromIdx, 1);
  list.splice(toIdx, 0, moved);
  return list;
}

export function updateDashboardCard(
  cards: DashboardCardConfig[],
  cardId: DashboardCardId,
  patch: Partial<Pick<DashboardCardConfig, 'visible' | 'span' | 'rows'>>,
): DashboardCardConfig[] {
  return normalizeDashboardCards(cards).map((card) =>
    card.id === cardId ? { ...card, ...patch } : card,
  );
}
