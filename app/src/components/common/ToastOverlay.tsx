import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useWorkbench } from '../../context/WorkbenchContext';

export function ToastOverlay() {
  const { toasts, dismissToast } = useWorkbench();
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[90] flex flex-col items-center gap-2 px-4"
      style={{ top: 'calc(1rem + var(--safe-top))' }}
      aria-live="polite"
    >
      {toasts.map((item) => {
        const icon =
          item.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          ) : item.tone === 'error' ? (
            <XCircle className="h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          );
        return (
          <div
            key={item.id}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-2xl border border-border-subtle bg-card/95 px-4 py-2.5 text-sm font-medium text-txt shadow-lg backdrop-blur"
          >
            {icon}
            <span className="min-w-0 flex-1">{item.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="关闭提示"
              className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
