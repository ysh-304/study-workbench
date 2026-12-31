import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  resolveGridCollisions,
  type CardSizeConstraint,
  type GridMetrics,
} from '../core/cardGridEngine';
import type { CardGridRect } from '../types/models';
import {
  DRAG_START_THRESHOLD_PX,
  INTERACTIVE_SELECTOR,
  LONG_PRESS_MOVE_LIMIT_PX,
  LONG_PRESS_MS,
  computeSnappedInteraction,
  getScrollContainer,
  layoutsEqual,
  rectKey,
  type ActivePointerSession,
  type LongPressSession,
  type ResizeHandle,
} from './cardGridInteractionHelpers';

export type { ResizeHandle };

export interface UseCardGridInteractionOptions {
  layout: CardGridRect[];
  cols: number;
  metrics: GridMetrics;
  constraints: ReadonlyMap<string, CardSizeConstraint>;
  titleMap: ReadonlyMap<string, string>;
  isEditing: boolean;
  vibrateEnabled: boolean;
  onEnterEditMode: () => void;
  onExitEditMode: () => void;
  onCommitLayout: (nextLayout: CardGridRect[]) => void;
}

export function useCardGridInteraction({
  layout,
  cols,
  metrics,
  constraints,
  titleMap,
  isEditing,
  vibrateEnabled,
  onEnterEditMode,
  onExitEditMode,
  onCommitLayout,
}: UseCardGridInteractionOptions) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<'drag' | 'resize' | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [previewLayout, setPreviewLayout] = useState<CardGridRect[] | null>(null);
  const [ghostRect, setGhostRect] = useState<CardGridRect | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const colsRef = useRef(cols);
  colsRef.current = cols;
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const constraintsRef = useRef(constraints);
  constraintsRef.current = constraints;
  const titleMapRef = useRef(titleMap);
  titleMapRef.current = titleMap;
  const vibrateRef = useRef(vibrateEnabled);
  vibrateRef.current = vibrateEnabled;
  const callbacksRef = useRef({ onEnterEditMode, onExitEditMode, onCommitLayout });
  callbacksRef.current = { onEnterEditMode, onExitEditMode, onCommitLayout };

  const longPressRef = useRef<LongPressSession | null>(null);
  const activeSessionRef = useRef<ActivePointerSession | null>(null);
  const suppressNextClickRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const announceTimerRef = useRef<number | null>(null);
  const detachLongPressRef = useRef<(() => void) | null>(null);
  const detachPointerRef = useRef<(() => void) | null>(null);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement(message);
    if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current);
    announceTimerRef.current = window.setTimeout(() => setLiveAnnouncement(''), 1400);
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearLongPress = useCallback(() => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current.timerId);
      longPressRef.current = null;
    }
    detachLongPressRef.current?.();
    detachLongPressRef.current = null;
  }, []);

  const clearActiveVisuals = useCallback(() => {
    setActiveCardId(null);
    setActiveMode(null);
    setDragOffset({ x: 0, y: 0 });
    setPreviewLayout(null);
    setGhostRect(null);
  }, []);

  const updateSessionFromPointer = useCallback((clientX: number, clientY: number) => {
    const session = activeSessionRef.current;
    if (!session) return;
    session.lastClientX = clientX;
    session.lastClientY = clientY;

    const scrollTop = getScrollContainer()?.scrollTop ?? 0;
    const totalDx = clientX - session.startClientX;
    const totalDy = clientY - session.startClientY + (scrollTop - session.startScrollTop);

    if (!session.started) {
      if (Math.hypot(totalDx, totalDy) < DRAG_START_THRESHOLD_PX) return;
      session.started = true;
      setActiveCardId(session.cardId);
      setActiveMode(session.mode);
    }

    if (session.mode === 'drag') setDragOffset({ x: totalDx, y: totalDy });

    const snap = computeSnappedInteraction(
      session,
      totalDx,
      totalDy,
      metricsRef.current,
      colsRef.current,
      constraintsRef.current,
    );
    if (!snap.changed || !snap.resolved || !snap.ghost) return;
    session.lastSnappedKey = snap.key;
    session.previewLayout = snap.resolved;
    session.ghostRect = snap.ghost;
    setPreviewLayout(snap.resolved);
    setGhostRect(snap.ghost);
  }, []);

  const ensureAutoScrollLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const step = () => {
      const session = activeSessionRef.current;
      if (!session) {
        rafRef.current = null;
        return;
      }
      const scrollEl = getScrollContainer();
      if (session.started && scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        let deltaScroll = 0;
        if (session.lastClientY < rect.top + 64) {
          deltaScroll = -Math.min(14, Math.ceil((rect.top + 64 - session.lastClientY) / 5));
        } else if (session.lastClientY > rect.bottom - 72) {
          deltaScroll = Math.min(14, Math.ceil((session.lastClientY - (rect.bottom - 72)) / 5));
        }
        if (deltaScroll !== 0) {
          const prev = scrollEl.scrollTop;
          scrollEl.scrollTop += deltaScroll;
          if (scrollEl.scrollTop !== prev) {
            updateSessionFromPointer(session.lastClientX, session.lastClientY);
          }
        }
      }
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [updateSessionFromPointer]);

  const finishPointerSession = useCallback(
    (commit: boolean) => {
      stopAutoScroll();
      detachPointerRef.current?.();
      detachPointerRef.current = null;

      const session = activeSessionRef.current;
      activeSessionRef.current = null;
      clearActiveVisuals();

      if (!session || !commit || !session.started || !session.previewLayout) return;
      if (!layoutsEqual(session.originLayout, session.previewLayout)) {
        suppressNextClickRef.current = true;
        callbacksRef.current.onCommitLayout(session.previewLayout);
        const label = titleMapRef.current.get(session.cardId) ?? '卡片';
        announce(session.mode === 'drag' ? `${label}已移动` : `${label}已调整大小`);
      }
    },
    [announce, clearActiveVisuals, stopAutoScroll],
  );

  const startPointerSession = useCallback(
    (
      mode: 'drag' | 'resize',
      cardId: string,
      pointerId: number,
      startClientX: number,
      startClientY: number,
      startScrollTop: number,
      captureEl: HTMLElement | null,
      alreadyStarted: boolean,
      handle?: ResizeHandle,
    ) => {
      const originLayout = layoutRef.current.map((item) => ({ ...item }));
      const originRect = originLayout.find((item) => item.id === cardId);
      if (!originRect) return;

      if (captureEl && typeof captureEl.setPointerCapture === 'function') {
        try {
          captureEl.setPointerCapture(pointerId);
        } catch {
          // 降级由 window 级监听器维持拖动会话
        }
      }

      activeSessionRef.current = {
        mode,
        handle,
        pointerId,
        cardId,
        startClientX,
        startClientY,
        startScrollTop,
        lastClientX: startClientX,
        lastClientY: startClientY,
        originLayout,
        originRect: { ...originRect },
        started: alreadyStarted,
        lastSnappedKey: rectKey(originRect),
        previewLayout: null,
        ghostRect: alreadyStarted ? { ...originRect } : null,
      };
      if (alreadyStarted) {
        setActiveCardId(cardId);
        setActiveMode(mode);
        setGhostRect({ ...originRect });
      }

      detachPointerRef.current?.();
      const onMove = (ev: PointerEvent) => {
        if (activeSessionRef.current?.pointerId !== ev.pointerId) return;
        ev.preventDefault();
        updateSessionFromPointer(ev.clientX, ev.clientY);
      };
      const onUp = (ev: PointerEvent) => {
        if (activeSessionRef.current?.pointerId === ev.pointerId) finishPointerSession(true);
      };
      const onCancel = (ev: PointerEvent) => {
        if (activeSessionRef.current?.pointerId === ev.pointerId) finishPointerSession(false);
      };
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      detachPointerRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };
      ensureAutoScrollLoop();
    },
    [ensureAutoScrollLoop, finishPointerSession, updateSessionFromPointer],
  );

  const handleCardPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cardId: string) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-card-control]')) return;

      const startScrollTop = getScrollContainer()?.scrollTop ?? 0;
      if (isEditing) {
        setSelectedCardId(cardId);
        startPointerSession('drag', cardId, e.pointerId, e.clientX, e.clientY, startScrollTop, e.currentTarget, false);
        return;
      }

      if (target?.closest?.(INTERACTIVE_SELECTOR)) return;

      clearLongPress();
      const { pointerId, clientX: startX, clientY: startY, currentTarget: targetEl } = e;
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId === pointerId && Math.hypot(ev.clientX - startX, ev.clientY - startY) > LONG_PRESS_MOVE_LIMIT_PX) {
          clearLongPress();
        }
      };
      const onEnd = (ev: PointerEvent) => {
        if (ev.pointerId === pointerId) clearLongPress();
      };
      const onScroll = () => clearLongPress();

      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      window.addEventListener('scroll', onScroll, { capture: true, passive: true });
      detachLongPressRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        window.removeEventListener('scroll', onScroll, { capture: true });
      };

      const timerId = window.setTimeout(() => {
        const lp = longPressRef.current;
        if (!lp) return;
        clearLongPress();
        if (vibrateRef.current && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(18);
        }
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 600);
        callbacksRef.current.onEnterEditMode();
        setSelectedCardId(lp.cardId);
        announce(`${titleMapRef.current.get(lp.cardId) ?? '卡片'}已进入布局编辑`);
        startPointerSession('drag', lp.cardId, lp.pointerId, lp.startX, lp.startY, lp.startScrollTop, lp.targetEl, true);
      }, LONG_PRESS_MS);

      longPressRef.current = { pointerId, cardId, startX, startY, startScrollTop, targetEl, timerId };
    },
    [announce, clearLongPress, isEditing, startPointerSession],
  );

  const handleResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, cardId: string, handle: ResizeHandle) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      setSelectedCardId(cardId);
      const startScrollTop = getScrollContainer()?.scrollTop ?? 0;
      startPointerSession('resize', cardId, e.pointerId, e.clientX, e.clientY, startScrollTop, e.currentTarget, true, handle);
    },
    [startPointerSession],
  );

  const handleClickCapture = useCallback((e: ReactMouseEvent) => {
    if (!suppressNextClickRef.current) return;
    suppressNextClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  useEffect(() => {
    if (!isEditing) {
      setSelectedCardId(null);
      if (activeSessionRef.current) finishPointerSession(false);
    }
  }, [finishPointerSession, isEditing]);

  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        e.preventDefault();
        callbacksRef.current.onExitEditMode();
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

      const current = layoutRef.current;
      const card = current.find((item) => item.id === selectedCardId);
      if (!card) return;
      const patch = e.shiftKey
        ? { w: card.w + delta[0], h: card.h + delta[1] }
        : { x: card.x + delta[0], y: card.y + delta[1] };
      const next = resolveGridCollisions(current, selectedCardId, patch, colsRef.current, constraintsRef.current);
      if (!layoutsEqual(current, next)) {
        callbacksRef.current.onCommitLayout(next);
        const label = titleMapRef.current.get(selectedCardId) ?? '卡片';
        announce(e.shiftKey ? `${label}已调整大小` : `${label}已移动`);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [announce, isEditing, selectedCardId]);

  useEffect(() => {
    return () => {
      clearLongPress();
      stopAutoScroll();
      detachPointerRef.current?.();
      if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current);
    };
  }, [clearLongPress, stopAutoScroll]);

  return {
    selectedCardId,
    setSelectedCardId,
    activeCardId,
    activeMode,
    dragOffset,
    displayLayout: previewLayout ?? layout,
    ghostRect,
    liveAnnouncement,
    handleCardPointerDown,
    handleResizePointerDown,
    handleClickCapture,
  };
}
