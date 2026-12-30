import { describe, expect, it } from 'vitest';
import { createSeedData } from '../db/defaults';
import { buildBackupPayload, validateBackupPayload } from './backup';

describe('backup validation', () => {
  it('accepts a valid exported payload', () => {
    const seed = createSeedData(1_700_000_000_000);
    const payload = buildBackupPayload({
      ...seed,
      mediaBlobs: [],
      activeFocus: null,
    });
    const res = validateBackupPayload(JSON.stringify(payload), { isForceLockActive: false });
    expect(res.ok).toBe(true);
  });

  it('blocks backup import during active force lock', () => {
    const seed = createSeedData(1_700_000_000_000);
    const payload = buildBackupPayload({
      ...seed,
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

    const seed = createSeedData(1_700_000_000_000);
    const payload = buildBackupPayload({
      ...seed,
      subjects: seed.subjects.filter((s) => s.id !== 'other'),
      mediaBlobs: [],
      activeFocus: null,
    });
    const res = validateBackupPayload(JSON.stringify(payload), { isForceLockActive: false });
    expect(res.ok).toBe(false);
  });
});
