import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
  dismissible?: boolean;
}

/**
 * 基于原生 <dialog>.showModal() 的顶层弹窗：
 * - 天然 top-layer，不受父级 overflow 或 transform 裁切；
 * - 遵照 Modern Web Guidance 不添加冗余 role="dialog" 与 aria-modal；
 * - 对不支持 closedby 的浏览器提供 pointerdown+pointerup 坐标回退。
 */
export function ModalDialog({
  open,
  title,
  onClose,
  children,
  maxWidthClass = 'max-w-md',
  dismissible = true,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.returnValue = '';
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    const handleCancel = (e: Event) => {
      if (!dismissible) {
        e.preventDefault();
      }
    };

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      pressedOutsideRef.current = dismissible && isOutside(e);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dismissible || !pressedOutsideRef.current) return;
      pressedOutsideRef.current = false;
      if (isOutside(e) && !('closedBy' in HTMLDialogElement.prototype)) {
        dialog.close();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [dismissible, onClose]);

  const closedByProps = { closedby: dismissible ? 'any' : 'none' } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`wb-dialog w-[calc(100vw-1.5rem)] ${maxWidthClass}`}
      {...closedByProps}
    >
      <div className="wb-dialog-surface flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-3xl border border-border-subtle bg-card text-txt shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <h1 id={titleId} className="text-base font-bold text-txt">
            {title}
          </h1>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭窗口"
            className="touch-min inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-txt-muted transition hover:bg-hover hover:text-txt"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>
        <div className="wb-scroller min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-6">
          {children}
        </div>
      </div>
    </dialog>
  );
}
