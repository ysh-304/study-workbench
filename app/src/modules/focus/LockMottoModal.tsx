import { useEffect, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { DEFAULT_LOCK_MOTTO, LOCK_MOTTO_PRESETS } from '../../db/defaults';
import { normalizeLockMotto } from '../../utils/focusGuard';
import { ModalDialog } from '../../components/common/ModalDialog';

interface LockMottoModalProps {
  open: boolean;
  value: string;
  onClose: () => void;
  onSave: (motto: string) => Promise<void> | void;
}

const MAX_LEN = 60;

export function LockMottoModal({ open, value, onClose, onSave }: LockMottoModalProps) {
  const [draft, setDraft] = useState(value || DEFAULT_LOCK_MOTTO);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setDraft(value || DEFAULT_LOCK_MOTTO);
  }, [open, value]);

  const previewText = normalizeLockMotto(draft, DEFAULT_LOCK_MOTTO, MAX_LEN);

  const handleSave = async () => {
    try {
      setSaving(true);
      await onSave(previewText);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="自定义锁屏激励语" maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="rounded-3xl bg-gradient-to-br from-[#0b1220] via-[#172554] to-[#0f172a] px-5 py-6 text-center text-white shadow-inner">
          <div className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-sky-200">
            学习工作台 · 强制锁机
          </div>
          <div className="mt-4 text-lg font-extrabold leading-relaxed tracking-wide">
            {previewText}
          </div>
          <div className="mt-3 text-4xl font-black tracking-tight tabular-nums text-white/95">
            25:00
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-txt-secondary">锁屏展示语句</span>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_LOCK_MOTTO)}
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              恢复默认
            </button>
          </div>
          <textarea
            rows={2}
            maxLength={MAX_LEN}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={DEFAULT_LOCK_MOTTO}
            className="wb-input resize-none leading-relaxed"
          />
          <div className="text-right text-xs text-txt-muted tabular-nums">
            {draft.length}/{MAX_LEN}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-txt-secondary">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>常用预设</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LOCK_MOTTO_PRESETS.map((preset) => {
              const selected = draft.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft(preset)}
                  className={`rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                    selected
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border-subtle bg-elevated text-txt-secondary hover:bg-hover'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button type="button" onClick={onClose} className="wb-btn wb-btn-outline h-11">
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="wb-btn wb-btn-primary h-11"
          >
            {saving ? '保存中…' : '保存激励语'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
