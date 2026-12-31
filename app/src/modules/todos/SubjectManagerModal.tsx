import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { SUBJECT_COLOR_PRESETS, SUBJECT_ICON_OPTIONS } from '../../db/defaults';
import { useStudyData, useToastActions } from '../../context/WorkbenchContext';
import type { Subject } from '../../types/models';
import { ModalDialog } from '../../components/common/ModalDialog';
import { SubjectIcon } from '../../components/common/SubjectBadge';

interface SubjectManagerModalProps {
  open: boolean;
  onClose: () => void;
}

export function SubjectManagerModal({ open, onClose }: SubjectManagerModalProps) {
  const { subjects, tasks, sessions, saveSubject, deleteSubject } = useStudyData();
  const { pushToast } = useToastActions();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(SUBJECT_COLOR_PRESETS[0]);
  const [icon, setIcon] = useState<string>(SUBJECT_ICON_OPTIONS[0]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setColor(SUBJECT_COLOR_PRESETS[0]);
    setIcon(SUBJECT_ICON_OPTIONS[0]);
  };

  const startEdit = (s: Subject) => {
    setEditingId(s.id);
    setName(s.name);
    setColor(s.color);
    setIcon(s.icon);
    setConfirmDeleteId(null);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      pushToast('请输入科目名称', 'error');
      return;
    }
    const now = Date.now();
    const existing = editingId ? subjects.find((s) => s.id === editingId) : null;
    await saveSubject({
      id: existing?.id ?? `sub-${now.toString(36)}`,
      name: trimmed,
      color,
      icon,
      sortOrder: existing?.sortOrder ?? subjects.length + 1,
      isDefault: existing?.isDefault,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    pushToast(existing ? '科目已更新' : '已新增科目', 'success');
    resetForm();
  };

  const handleDelete = async (id: string) => {
    const usedTasks = tasks.filter((t) => t.subjectId === id).length;
    const usedSessions = sessions.filter((s) => s.subjectId === id).length;
    if ((usedTasks > 0 || usedSessions > 0) && confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    await deleteSubject(id);
    setConfirmDeleteId(null);
    if (editingId === id) resetForm();
    pushToast('科目已删除', 'info');
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="管理自定义科目" maxWidthClass="max-w-lg">
      <div className="space-y-4">
        <div className="space-y-3 rounded-2xl border border-border-subtle bg-elevated/60 p-3.5">
          <div className="text-xs font-bold text-txt-secondary">
            {editingId ? '编辑科目' : '新增科目'}
          </div>
          <input
            type="text"
            maxLength={20}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="科目名称"
            className="wb-input h-10"
          />

          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`选择颜色 ${c}`}
                className={`h-7 w-7 rounded-full transition ${
                  color === c ? 'scale-110 ring-2 ring-txt ring-offset-2 ring-offset-card' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SUBJECT_ICON_OPTIONS.map((ic) => (
              <button
                key={ic}
                type="button"
                onClick={() => setIcon(ic)}
                aria-label={`选择图标 ${ic}`}
                className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                  icon === ic
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border-subtle bg-card text-txt-secondary hover:bg-hover'
                }`}
              >
                <SubjectIcon name={ic} className="h-4 w-4" />
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            {editingId && (
              <button type="button" onClick={resetForm} className="wb-btn wb-btn-outline h-9 px-3 text-xs">
                取消编辑
              </button>
            )}
            <button type="button" onClick={() => void handleSave()} className="wb-btn wb-btn-primary h-9 px-4 text-xs">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{editingId ? '保存修改' : '添加科目'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {subjects.map((s) => {
            const taskCount = tasks.filter((t) => t.subjectId === s.id).length;
            const sessCount = sessions.filter((x) => x.subjectId === s.id).length;
            const confirming = confirmDeleteId === s.id;
            return (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-card px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: s.color }}
                  >
                    <SubjectIcon name={s.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-txt">{s.name}</div>
                    <div className="text-[11px] text-txt-muted tabular-nums">
                      {taskCount} 条待办 · {sessCount} 次专注
                    </div>
                  </div>
                </div>

                {!s.isDefault && (
                  <div className="flex items-center gap-1.5">
                    {confirming ? (
                      <>
                        <span className="text-xs text-rose-600 dark:text-rose-400">迁移至不分类？</span>
                        <button
                          type="button"
                          onClick={() => void handleDelete(s.id)}
                          className="wb-btn h-8 bg-rose-600 px-2.5 text-xs text-white hover:bg-rose-700"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="wb-btn wb-btn-outline h-8 px-2 text-xs"
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(s)}
                          aria-label={`编辑${s.name}`}
                          className="wb-btn wb-btn-ghost h-8 w-8 p-0"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(s.id)}
                          aria-label={`删除${s.name}`}
                          className="wb-btn wb-btn-ghost h-8 w-8 p-0 text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ModalDialog>
  );
}
