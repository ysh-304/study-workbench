import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  bringCardToFront,
  type CardPixelConstraint,
  type GuideLine,
  type ResizeEdge,
} from '../core/freeLayoutEngine';
import type { CardGridRect, LayoutSnapOptions } from '../types/models';
import {
  DRAG_START_THRESHOLD_PX,
  INTERACTIVE_SELECTOR,
  LONG_PRESS_MOVE_LIMIT_PX,
  LONG_PRESS_MS,
  evaluatePointerStep,
  getScrollContainer,
  rectsEqual,
  type ActivePointerSession,
  type LongPressSession,
} from './cardGridInteractionHelpers';
import { useFreeLayoutKeyboard } from './useFreeLayoutKeyboard';

export interface UseCardGridInteractionOptions {
  layout: CardGridRect[];
  canvasWidth: number;
  constraints: ReadonlyMap<string, CardPixelConstraint>;
  titleMap: ReadonlyMap<string, string>;
  snapOptions: LayoutSnapOptions;
  isEditing: boolean;
  vibrateEnabled: boolean;
  onEnterEditMode: () => void;
  onExitEditMode: () => void;
  onCommitLayout: (nextLayout: CardGridRect[]) => void;
}

export function useCardGridInteraction({
  layout,
  canvasWidth,
  constraints,
  titleMap,
  snapOptions,
  isEditing,
  vibrateEnabled,
  onEnterEditMode,
  onExitEditMode,
  onCommitLayout,
}: UseCardGridInteractionOptions) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<'drag' | 'resize' | null>(null);
  const [liveRect, setLiveRect] = useState<CardGridRect | null>(null);
  const [guides, setGuides] = useState<GuideLine[]>([]);
  const [landingOutline, setLandingOutline] = useState<CardGridRect | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const widthRef = useRef(canvasWidth);
  widthRef.current = canvasWidth;
  const constraintsRef = useRef(constraints);
  constraintsRef.current = constraints;
  const titleMapRef = useRef(titleMap);
  titleMapRef.current = titleMap;
  const snapOptsRef = useRef(snapOptions);
  snapOptsRef.current = snapOptions;
  const vibrateRef = useRef(vibrateEnabled);
  vibrateRef.current = vibrateEnabled;
  const callbacksRef = useRef({ onEnterEditMode, onExitEditMode, onCommitLayout });
  callbacksRef.current = { onEnterEditMode, onExitEditMode, onCommitLayout };

  const altPressedRef = useRef(false);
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
    setLiveRect(null);
    setGuides([]);
    setLandingOutline(null);
  }, []);

  const updateSessionFromPointer = useCallback((clientX: number, clientY: number) => {
    const session = activeSessionRef.current;
    if (!session) return;
    session.lastClientX = clientX;
    session.lastClientY = clientY;

    const scrollTop = getScrollContainer()?.scrollTop ?? 0;
    const dx = clientX - session.startClientX;
    const dy = clientY - session.startClientY + (scrollTop - session.startScrollTop);

    if (!session.started) {
      if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD_PX) return;
      session.started = true;
      setActiveCardId(session.cardId);
      setActiveMode(session.mode);
    }

    const res = evaluatePointerStep(
      session,
      dx,
      dy,
      widthRef.current,
      snapOptsRef.current,
      constraintsRef.current,
      altPressedRef.current,
    );
    session.liveRect = res.rect;
    session.landingOutline = res.landingOutline;
    setLiveRect(res.rect);
    setLandingOutline(res.landingOutline);
    setGuides(res.guides);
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

      if (!session || !commit || !session.started) return;
      const finalRect = session.landingOutline ?? session.liveRect;
      const changed = !rectsEqual(session.originRect, finalRect);
      if (changed) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => { suppressNextClickRef.current = false; }, 120);
        const updated = session.originLayout.map((item) =>
          item.id === session.cardId ? { ...finalRect } : { ...item },
        );
        callbacksRef.current.onCommitLayout(bringCardToFront(updated, session.cardId));
        const label = titleMapRef.current.get(session.cardId) ?? '卡片';
        announce(session.mode === 'drag' ? `${label}已移动` : `${label}已调整大小`);
      } else if (snapOptsRef.current.allowOverlap) {
        callbacksRef.current.onCommitLayout(bringCardToFront(session.originLayout, session.cardId));
      }
    },
    [announce, clearActiveVisuals, stopAutoScroll],
  );

  const startPointerSession = useCallback(
    (
      mode: 'drag' | 'resize',
      cardId: string,
      pointerId: number,
      pointerType: string,
      startClientX: number,
      startClientY: number,
      startScrollTop: number,
      captureEl: HTMLElement | null,
      alreadyStarted: boolean,
      edge?: ResizeEdge,
    ) => {
      const originLayout = layoutRef.current.map((item) => ({ ...item }));
      const originRect = originLayout.find((item) => item.id === cardId);
      if (!originRect) return;

      if (captureEl && typeof captureEl.setPointerCapture === 'function') {
        try {
          captureEl.setPointerCapture(pointerId);
        } catch {
          // 降级由 window 监听维持拖动
        }
      }

      activeSessionRef.current = {
        mode,
        edge,
        pointerId,
        pointerType,
        cardId,
        startClientX,
        startClientY,
        startScrollTop,
        lastClientX: startClientX,
        lastClientY: startClientY,
        originLayout,
        originRect: { ...originRect },
        started: alreadyStarted,
        liveRect: { ...originRect },
        landingOutline: null,
      };
      if (alreadyStarted) {
        setActiveCardId(cardId);
        setActiveMode(mode);
        setLiveRect({ ...originRect });
      }

      detachPointerRef.current?.();
      const onMove = (ev: PointerEvent) => {
        if (activeSessionRef.current?.pointerId !== ev.pointerId) return;
        ev.preventDefault();
        altPressedRef.current = ev.altKey;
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
      altPressedRef.current = e.altKey;

      const startScrollTop = getScrollContainer()?.scrollTop ?? 0;
      if (isEditing) {
        setSelectedCardId(cardId);
        startPointerSession(
          'drag',
          cardId,
          e.pointerId,
          e.pointerType,
          e.clientX,
          e.clientY,
          startScrollTop,
          e.currentTarget,
          false,
        );
        return;
      }

      if (target?.closest?.(INTERACTIVE_SELECTOR)) return;

      clearLongPress();
      const { pointerId, pointerType, clientX: startX, clientY: startY, currentTarget: targetEl } = e;
      const onMove = (ev: PointerEvent) => {
        if (
          ev.pointerId === pointerId &&
          Math.hypot(ev.clientX - startX, ev.clientY - startY) > LONG_PRESS_MOVE_LIMIT_PX
        ) {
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
        startPointerSession(
          'drag',
          lp.cardId,
          lp.pointerId,
          lp.pointerType,
          lp.startX,
          lp.startY,
          lp.startScrollTop,
          lp.targetEl,
          true,
        );
      }, LONG_PRESS_MS);

      longPressRef.current = { pointerId, pointerType, cardId, startX, startY, startScrollTop, targetEl, timerId };
    },
    [announce, clearLongPress, isEditing, startPointerSession],
  );

  const handleResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, cardId: string, edge: ResizeEdge) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      altPressedRef.current = e.altKey;
      setSelectedCardId(cardId);
      const startScrollTop = getScrollContainer()?.scrollTop ?? 0;
      startPointerSession(
        'resize',
        cardId,
        e.pointerId,
        e.pointerType,
        e.clientX,
        e.clientY,
        startScrollTop,
        e.currentTarget,
        true,
        edge,
      );
    },
    [startPointerSession],
  );

  const handleClickCapture = useCallback((e: ReactMouseEvent) => {
    if (!suppressNextClickRef.current) return;
    suppressNextClickRef.current = false;
    if ((e.target as HTMLElement | null)?.closest?.('[data-no-card-longpress]')) return;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  useEffect(() => {
    if (!isEditing) {
      setSelectedCardId(null);
      if (activeSessionRef.current) finishPointerSession(false);
    }
  }, [finishPointerSession, isEditing]);

  const exitEditStable = useCallback(() => callbacksRef.current.onExitEditMode(), []);
  const commitLayoutStable = useCallback(
    (nextLayout: CardGridRect[]) => callbacksRef.current.onCommitLayout(nextLayout),
    [],
  );

  useFreeLayoutKeyboard({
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
    onExitEditMode: exitEditStable,
    onCommitLayout: commitLayoutStable,
    announce,
  });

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
    liveRect,
    guides,
    landingOutline,
    liveAnnouncement,
    handleCardPointerDown,
    handleResizePointerDown,
    handleClickCapture,
  };
}
