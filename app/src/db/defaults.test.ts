import { describe, expect, it } from 'vitest';
import type { CheckinRecord, FocusSession, NoteItem, StudyTask } from '../types/models';
import {
  CURRENT_SCHEMA_VERSION,
  createEmptyWorkbenchData,
  findLegacySeedKeysToDelete,
} from './defaults';

describe('clean workbench defaults and legacy seed cleanup', () => {
  it('creates an empty workbench without demo tasks, notes, sessions, or checkins', () => {
    const data = createEmptyWorkbenchData(1_700_000_000_000);
    expect(data.settings.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expect(data.subjects.some((s) => s.id === 'other')).toBe(true);
    expect(data.tasks).toEqual([]);
    expect(data.notes).toEqual([]);
    expect(data.sessions).toEqual([]);
    expect(data.checkins).toEqual([]);
    expect(data.settings.focusAllowedApps).toEqual([]);
    expect(data.settings.focusLockPin).toBe('');
    expect(data.settings.wallpaper.source).toBe('none');
    expect(data.settings.wallpaper.favorites).toEqual([]);
  });

  it('identifies all v0.1.0 built-in seed records and exact-match seed checkins', () => {
    const seedTs1 = 1_700_000_000_000;
    const seedTs2 = 1_700_086_400_000;

    const tasks: StudyTask[] = [
      {
        id: 'task-seed-1',
        title: '完成线代特征值习题 10 道',
        subjectId: 'math',
        dateKey: '2026-12-31',
        estimatedMinutes: 45,
        priority: 'high',
        completed: false,
        subtasks: [],
        sortOrder: 1,
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
      {
        id: 'task-seed-2',
        title: '精读英语阅读真题 2 篇',
        subjectId: 'english',
        dateKey: '2026-12-31',
        estimatedMinutes: 35,
        priority: 'medium',
        completed: false,
        subtasks: [],
        sortOrder: 2,
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
      {
        id: 'task-seed-3',
        title: '晚间 15 分钟复盘与打卡',
        subjectId: 'reading',
        dateKey: '2026-12-31',
        estimatedMinutes: 15,
        priority: 'low',
        completed: true,
        subtasks: [],
        sortOrder: 3,
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
    ];

    const notes: NoteItem[] = [
      {
        id: 'note-seed-1',
        title: '本周学习计划',
        folder: '计划',
        tags: [],
        content: 'demo',
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
      {
        id: 'note-seed-2',
        title: '防分心与锁机策略',
        folder: '方法论',
        tags: [],
        content: 'demo',
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
    ];

    const sessions: FocusSession[] = [
      {
        id: 'sess-seed-1',
        taskTitleSnapshot: '高数与专业课专注',
        subjectId: 'math',
        dateKey: '2026-12-30',
        mode: 'pomodoro',
        targetDurationSec: 1500,
        effectiveDurationSec: 1500,
        startedAt: seedTs1 - 1500_000,
        endedAt: seedTs1,
        pausedTotalSec: 0,
        strictMode: true,
        forceLock: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: seedTs1,
      },
      {
        id: 'sess-seed-12',
        taskTitleSnapshot: '英语阅读精练',
        subjectId: 'english',
        dateKey: '2026-12-19',
        mode: 'countdown',
        targetDurationSec: 2100,
        effectiveDurationSec: 2100,
        startedAt: seedTs2 - 2100_000,
        endedAt: seedTs2,
        pausedTotalSec: 0,
        strictMode: true,
        forceLock: true,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: seedTs2,
      },
    ];

    const checkins: CheckinRecord[] = [
      {
        dateKey: '2026-12-30',
        mood: 'focused',
        reflection: '完成 25 分钟有效学习',
        createdAt: seedTs1,
        updatedAt: seedTs1,
      },
      {
        dateKey: '2026-12-19',
        mood: 'happy',
        reflection: '完成 35 分钟有效学习',
        createdAt: seedTs2,
        updatedAt: seedTs2,
      },
    ];

    const res = findLegacySeedKeysToDelete({ tasks, notes, sessions, checkins });
    expect(res.taskIds).toEqual(['task-seed-1', 'task-seed-2', 'task-seed-3']);
    expect(res.noteIds).toEqual(['note-seed-1', 'note-seed-2']);
    expect(res.sessionIds).toEqual(['sess-seed-1', 'sess-seed-12']);
    expect(res.checkinDateKeys).toEqual(['2026-12-30', '2026-12-19']);
  });

  it('never deletes user-created records or user-edited checkins', () => {
    const seedTs = 1_700_000_000_000;

    const tasks: StudyTask[] = [
      {
        id: 'task-user-1',
        title: '背单词',
        subjectId: 'english',
        dateKey: '2026-12-31',
        estimatedMinutes: 20,
        priority: 'medium',
        completed: false,
        subtasks: [],
        sortOrder: 1,
        createdAt: seedTs,
        updatedAt: seedTs,
      },
    ];

    const notes: NoteItem[] = [
      {
        id: 'note-user-1',
        title: '我的学习计划',
        folder: '收集箱',
        tags: [],
        content: '用户内容',
        createdAt: seedTs,
        updatedAt: seedTs,
      },
    ];

    const sessions: FocusSession[] = [
      {
        id: 'sess-seed-1',
        taskTitleSnapshot: '旧示例',
        subjectId: 'math',
        dateKey: '2026-12-30',
        mode: 'pomodoro',
        targetDurationSec: 1500,
        effectiveDurationSec: 1500,
        startedAt: seedTs - 1500_000,
        endedAt: seedTs,
        pausedTotalSec: 0,
        strictMode: true,
        forceLock: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: seedTs,
      },
      {
        id: 'sess-user-1',
        taskTitleSnapshot: '用户专注',
        subjectId: 'coding',
        dateKey: '2026-12-29',
        mode: 'countdown',
        targetDurationSec: 1800,
        effectiveDurationSec: 1800,
        startedAt: seedTs - 86_400_000,
        endedAt: seedTs - 84_600_000,
        pausedTotalSec: 0,
        strictMode: true,
        forceLock: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        createdAt: seedTs - 84_600_000,
      },
    ];

    const checkins: CheckinRecord[] = [
      // Same day as seed session, but user edited reflection
      {
        dateKey: '2026-12-30',
        mood: 'focused',
        reflection: '今天独立刷完了章节习题',
        createdAt: seedTs,
        updatedAt: seedTs + 5000,
      },
      // Same reflection format and day, but timestamp differs
      {
        dateKey: '2026-12-30',
        mood: 'calm',
        reflection: '完成 25 分钟有效学习',
        createdAt: seedTs + 1000,
        updatedAt: seedTs + 1000,
      },
      // User's own checkin on another day
      {
        dateKey: '2026-12-29',
        mood: 'happy',
        reflection: '完成 30 分钟有效学习',
        createdAt: seedTs - 84_600_000,
        updatedAt: seedTs - 84_600_000,
      },
    ];

    const res = findLegacySeedKeysToDelete({ tasks, notes, sessions, checkins });
    expect(res.taskIds).toEqual([]);
    expect(res.noteIds).toEqual([]);
    expect(res.sessionIds).toEqual(['sess-seed-1']);
    expect(res.checkinDateKeys).toEqual([]);
  });
});
