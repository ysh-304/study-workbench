import type { BackupPayload } from '../types/models';
import type { LoadedWorkbenchData } from '../db/database';

export function buildBackupPayload(data: LoadedWorkbenchData): BackupPayload {
  return {
    app: 'study-workbench',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      settings: data.settings,
      subjects: data.subjects,
      tasks: data.tasks,
      sessions: data.sessions,
      checkins: data.checkins,
      notes: data.notes,
    },
  };
}

export function downloadBackupJson(data: LoadedWorkbenchData): void {
  const payload = buildBackupPayload(data);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `study-workbench-backup-${payload.exportedAt.slice(0, 10)}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function validateBackupPayload(
  rawText: string,
  options: { isForceLockActive: boolean },
): { ok: true; payload: BackupPayload } | { ok: false; error: string } {
  if (options.isForceLockActive) {
    return { ok: false, error: '强制锁机专注期间禁止覆盖导入备份' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: '备份文件不是有效的 JSON 格式' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '备份文件内容格式错误' };
  }
  const obj = parsed as Partial<BackupPayload>;
  if (obj.app !== 'study-workbench' || obj.schemaVersion !== 1) {
    return { ok: false, error: '不兼容的备份来源或版本号' };
  }
  const d = obj.data;
  if (!d || typeof d !== 'object') {
    return { ok: false, error: '备份缺少核心数据节点' };
  }
  if (!d.settings || typeof d.settings !== 'object' || d.settings.id !== 'singleton') {
    return { ok: false, error: '备份缺少有效的设置项' };
  }
  if (
    !Array.isArray(d.subjects) ||
    !Array.isArray(d.tasks) ||
    !Array.isArray(d.sessions) ||
    !Array.isArray(d.checkins) ||
    !Array.isArray(d.notes)
  ) {
    return { ok: false, error: '备份数据列表不完整' };
  }
  const hasDefaultSubject = d.subjects.some((s) => s && s.id === 'other');
  if (!hasDefaultSubject) {
    return { ok: false, error: '备份缺少默认不分类科目' };
  }
  return { ok: true, payload: obj as BackupPayload };
}
