import { useEffect, type MutableRefObject } from 'react';
import {
  bringCardToFront,
  computeCanvasHeightPx,
  snapMoveRect,
  snapResizeRect,
  type CardPixelConstraint,
} from '../core/freeLayoutEngine';
import type { CardGridRect, LayoutSnapOptions } from '../types/models';
import { rectsEqual, type ActivePointerSession } from './cardGridInteractionHelpers';

interface UseFreeLayoutKeyboardOptions {
  isEditing: boolean;
  selectedCardId: string | null;
  layoutRef: MutableRefObject<CardGridRect[]>;
  widthRef: MutableRefObject<number>;
  constraintsRef: MutableRefObject<ReadonlyMap<string, CardPixelConstraint>>;
  titleMapRef: MutableRefObject<ReadonlyMap<string, string>>;
  snapOptsRef: MutableRefObject<LayoutSnapOptions>;
  altPressedRef: MutableRefObject<boolean>;
  activeSessionRef: MutableRefObject<ActivePointerSession | null>;
  updateSessionFromPointer: (clientX: number, clientY: number) => void;
  onExitEditMode: () => void;
  onCommitLayout: (nextLayout: CardGridRect[]) => void;
  announce: (message: string) => void;
}

/**
 * 编辑态键盘交互：
 * - Alt 按住/松开实时切换临时自由微调（取消磁吸）；
 * - Esc 退出编辑态（忽略已打开的 dialog）；
 * - 方向键移动 8px、Shift+方向键缩放 8px、Alt+方向键精调 1px。
 */
export function useFreeLayoutKeyboard({
  isEditing,
  selectedCardId,
  layoutRef,
  widthRef,
  constraintsRef,
  titleMapRef,
  snapOptsRef,
  altPressedRef,
  activeSessionRef,
  updateSessionFromPointer,
  onExitEditMode,
  onCommitLayout,
  announce,
}: UseFreeLayoutKeyboardOptions) {
  useEffect(() => {
    if (!isEditing) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        altPressedRef.current = true;
        const s = activeSessionRef.current;
        if (s?.started) updateSessionFromPointer(s.lastClientX, s.lastClientY);
        return;
      }
      if (e.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        e.preventDefault();
        onExitEditMode();
        return;
      }
      if (!selectedCardId) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;

      const deltaMap: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const delta = deltaMap[e.key];
      if (!delta) return;
      e.preventDefault();

      const step = e.altKey ? 1 : 8;
      const current = layoutRef.current;
      const card = current.find((item) => item.id === selectedCardId);
      if (!card) return;
      const others = current.filter((item) => item.id !== selectedCardId);

      const nextRect = e.shiftKey
        ? snapResizeRect(
            card,
            delta[0] !== 0 ? 'e' : 's',
            delta[0] * step,
            delta[1] * step,
            others,
            widthRef.current,
            constraintsRef.current.get(selectedCardId),
            { ...snapOptsRef.current, snapEnabled: false, altPressed: true },
          ).rect
        : snapMoveRect(
            { ...card, x: card.x + delta[0] * step, y: card.y + delta[1] * step },
            others,
            widthRef.current,
            computeCanvasHeightPx(current, 240),
            { ...snapOptsRef.current, snapEnabled: false, altPressed: true },
          ).rect;

      if (!rectsEqual(card, nextRect)) {
        const updated = current.map((item) => (item.id === selectedCardId ? nextRect : item));
        onCommitLayout(bringCardToFront(updated, selectedCardId));
        const label = titleMapRef.current.get(selectedCardId) ?? '卡片';
        announce(e.shiftKey ? `${label}已调整大小` : `${label}已移动`);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        altPressedRef.current = false;
        const s = activeSessionRef.current;
        if (s?.started) updateSessionFromPointer(s.lastClientX, s.lastClientY);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activeSessionRef,
    altPressedRef,
    announce,
    constraintsRef,
    isEditing,
    layoutRef,
    onCommitLayout,
    onExitEditMode,
    selectedCardId,
    snapOptsRef,
    titleMapRef,
    updateSessionFromPointer,
    widthRef,
  ]);
}
