import { describe, expect, it } from 'vitest';
import {
  filterVisibleCardsByModules,
  getOrderedEnabledModules,
  moveDashboardCard,
  moveModuleOrder,
  reorderDashboardCards,
  toggleModuleEnabled,
  updateDashboardCard,
} from './moduleRegistry';
import { DEFAULT_DASHBOARD_CARDS } from '../db/defaults';

describe('moduleRegistry & Bento layout', () => {
  it('toggles and reorders enabled modules safely', () => {
    const initial = ['focus', 'todos', 'notes', 'checkin'] as const;
    const removed = toggleModuleEnabled([...initial], 'notes');
    expect(removed).toEqual(['focus', 'todos', 'checkin']);
    expect(toggleModuleEnabled(removed, 'notes')).toEqual(['focus', 'todos', 'checkin', 'notes']);

    const moved = moveModuleOrder([...initial], 'todos', 'up');
    expect(moved).toEqual(['todos', 'focus', 'notes', 'checkin']);
    expect(getOrderedEnabledModules(moved).map((m) => m.id)).toEqual(moved);
  });

  it('filters hidden dashboard cards when module is disabled without losing config', () => {
    const cards = DEFAULT_DASHBOARD_CARDS.map((c) => ({ ...c }));
    const visible = filterVisibleCardsByModules(cards, ['focus', 'todos']);
    expect(visible.map((c) => c.id)).toEqual(['builtin:focus', 'builtin:todos']);
    expect(cards).toHaveLength(5);
  });

  it('updates card span, rows, visibility, and ordering', () => {
    const moved = moveDashboardCard(DEFAULT_DASHBOARD_CARDS, 'builtin:checkin', 'up');
    expect(moved[0].id).toBe('builtin:checkin');

    const reordered = reorderDashboardCards(DEFAULT_DASHBOARD_CARDS, 'builtin:heatmap', 'builtin:focus');
    expect(reordered[0].id).toBe('builtin:heatmap');

    const updated = updateDashboardCard(DEFAULT_DASHBOARD_CARDS, 'builtin:focus', {
      span: 12,
      rows: 2,
      visible: false,
    });
    const focus = updated.find((c) => c.id === 'builtin:focus');
    expect(focus).toEqual({ id: 'builtin:focus', span: 12, rows: 2, visible: false });
  });
});
