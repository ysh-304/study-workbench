import { describe, expect, it } from 'vitest';
import { createEmptyWorkbenchData } from '../db/defaults';
import { buildBackupPayload, validateBackupPayload } from './backup';

describe('backup validation', () => {
  it('accepts a valid exported payload (empty and with user records)', () => {
    const empty = createEmptyWorkbenchData(1_700_000_000_000);
    const emptyPayload = buildBackupPayload({
      ...empty,
      mediaBlobs: [],
      activeFocus: null,
    });
    expect(validateBackupPayload(JSON.stringify(emptyPayload), { isForceLockActive: false }).ok).toBe(true);

    const populatedPayload = buildBackupPayload({
      ...empty,
      tasks: [
        {
          id: 'task-user-1',
          title: '复习线性代数',
          subjectId: 'math',
          dateKey: '2026-12-31',
          estimatedMinutes: 30,
          priority: 'medium',
          completed: false,
          subtasks: [],
          sortOrder: 1,
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_000_000,
        },
      ],
      mediaBlobs: [],
      activeFocus: null,
    });
    expect(
      validateBackupPayload(JSON.stringify(populatedPayload), { isForceLockActive: false }).ok,
    ).toBe(true);
  });

  it('blocks backup import during active force lock', () => {
    const initial = createEmptyWorkbenchData(1_700_000_000_000);
    const payload = buildBackupPayload({
      ...initial,
      mediaBlobs: [],
      activeFocus: null,
    });
    const res = validateBackupPayload(JSON.stringify(payload), { isForceLockActive: true });
    expect(res.ok).toBe(false);
  });

  it('rejects malformed or missing-default-subject payloads', () => {
    expect(validateBackupPayload('{broken', { isForceLockActive: false }).ok).toBe(false);
    expect(
      validateBackupPayload(JSON.stringify({ app: 'other', schemaVersion: 1 }), {
        isForceLockActive: false,
      }).ok,
    ).toBe(false);

    const initial = createEmptyWorkbenchData(1_700_000_000_000);
    const payload = buildBackupPayload({
      ...initial,
      subjects: initial.subjects.filter((s) => s.id !== 'other'),
      mediaBlobs: [],
      activeFocus: null,
    });
    const res = validateBackupPayload(JSON.stringify(payload), { isForceLockActive: false });
    expect(res.ok).toBe(false);
  });
});
