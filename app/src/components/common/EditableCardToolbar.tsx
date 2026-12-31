import { Check, Plus, RotateCcw } from 'lucide-react';

interface HiddenCardItem {
  id: string;
  title: string;
}

interface EditableCardToolbarProps {
  allowHide: boolean;
  hiddenCards: HiddenCardItem[];
  onRestoreCard: (cardId: string) => void;
  onResetDefault: () => void;
  onFinish: () => void;
}

/** 二维自由网格编辑态顶部悬浮液态玻璃工具条 */
export function EditableCardToolbar({
  allowHide,
  hiddenCards,
  onRestoreCard,
  onResetDefault,
  onFinish,
}: EditableCardToolbarProps) {
  return (
    <div
      data-no-card-longpress
      className="wb-card wb-glass-chrome sticky top-2 z-30 mb-3 flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 md:px-4"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="text-xs font-semibold text-txt">
          布局编辑中 · 拖动卡片移位，拖边角调长宽
        </div>
        {allowHide && hiddenCards.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-txt-muted">恢复隐藏卡片：</span>
            {hiddenCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onRestoreCard(card.id)}
                className="inline-flex h-6 items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2.5 text-[11px] font-semibold text-accent transition hover:brightness-95"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>{card.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onResetDefault}
          className="wb-btn wb-btn-outline h-8 px-3 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>恢复本页默认</span>
        </button>
        <button
          type="button"
          onClick={onFinish}
          className="wb-btn wb-btn-primary h-8 px-3 text-xs"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>完成</span>
        </button>
      </div>
    </div>
  );
}
