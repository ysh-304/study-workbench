import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { GripHorizontal, Minimize2, RotateCcw, X } from 'lucide-react';
import { clampFloatingPosition } from '../../../core/musicPlayer';
import { useMusicPlayer } from '../../../context/MusicPlayerContext';
import type { AllowedAppItem, MusicWindowPosition } from '../../../types/models';
import { MusicExternalTab } from './MusicExternalTab';
import { MusicLocalTab } from './MusicLocalTab';
import { MusicMiniBar } from './MusicMiniBar';

interface FocusMusicWindowProps {
  isImmersive: boolean;
  isForceLockActive: boolean;
  allowedApps: AllowedAppItem[];
}

const KEYBOARD_STEP_PX = 15;
const DRAG_THRESHOLD_PX = 4;

/**
 * 自习室双源音乐播放器可折叠浮动窗：
 * - 三态：hidden / mini / expanded
 * - Pad（>=768px）：专用拖拽把手（setPointerCapture、4px 阈值、方向键 15px、aria-live 播报与重置停靠）
 * - 手机（<768px）：自动贴底安全区居中停靠防遮挡计时器
 */
export function FocusMusicWindow({
  isImmersive,
  isForceLockActive,
  allowedApps,
}: FocusMusicWindowProps) {
  const { sourceMode, setSourceMode, windowMode, setWindowMode, windowPos, setWindowPos } =
    useMusicPlayer();

  const panelRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
  } | null>(null);

  const [isDesktop, setIsDesktop] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 768),
  );
  const [dragging, setDragging] = useState(false);
  const [livePos, setLivePos] = useState<MusicWindowPosition | null>(null);
  const livePosRef = useRef<MusicWindowPosition | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const onResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (desktop && windowPos && panelRef.current) {
        const rect = panelRef.current.getBoundingClientRect();
        const clamped = clampFloatingPosition(
          windowPos,
          { width: window.innerWidth, height: window.innerHeight },
          { width: rect.width || 320, height: rect.height || 400 },
        );
        if (clamped.x !== windowPos.x || clamped.y !== windowPos.y) {
          setWindowPos(clamped);
        }
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setWindowPos, windowPos]);

  const announce = useCallback((msg: string) => {
    setAnnouncement(msg);
    window.setTimeout(() => setAnnouncement(''), 1000);
  }, []);

  if (windowMode === 'hidden') return null;

  const commitClampedPos = (raw: MusicWindowPosition, label?: string) => {
    const rect = panelRef.current?.getBoundingClientRect();
    const clamped = clampFloatingPosition(
      raw,
      { width: window.innerWidth, height: window.innerHeight },
      { width: rect?.width || 320, height: rect?.height || (windowMode === 'mini' ? 56 : 420) },
    );
    livePosRef.current = null;
    setLivePos(null);
    setWindowPos(clamped);
    if (label) announce(label);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isDesktop || e.button !== 0 || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      setDragging(true);
    }
    const rect = panelRef.current?.getBoundingClientRect();
    const next = clampFloatingPosition(
      { x: e.clientX - d.offsetX, y: e.clientY - d.offsetY },
      { width: window.innerWidth, height: window.innerHeight },
      { width: rect?.width || 320, height: rect?.height || 420 },
    );
    livePosRef.current = next;
    setLivePos(next);
  };

  const handlePointerEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    const finalPos = livePosRef.current;
    if (d?.moved && finalPos) {
      commitClampedPos(finalPos, '音乐窗口位置已更新');
    } else {
      livePosRef.current = null;
      setLivePos(null);
    }
  };

  const handleKeyMove = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!isDesktop || !panelRef.current) return;
    const deltas: Record<string, [number, number, string]> = {
      ArrowLeft: [-KEYBOARD_STEP_PX, 0, '向左移动'],
      ArrowRight: [KEYBOARD_STEP_PX, 0, '向右移动'],
      ArrowUp: [0, -KEYBOARD_STEP_PX, '向上移动'],
      ArrowDown: [0, KEYBOARD_STEP_PX, '向下移动'],
    };
    const move = deltas[e.key];
    if (!move) return;
    e.preventDefault();
    const rect = panelRef.current.getBoundingClientRect();
    commitClampedPos({ x: rect.left + move[0], y: rect.top + move[1] }, `音乐窗口已${move[2]}`);
  };

  const effectivePos = isDesktop ? (livePos ?? windowPos) : null;
  const posStyle = effectivePos
    ? { left: `${effectivePos.x}px`, top: `${effectivePos.y}px` }
    : undefined;

  const anchorClass = effectivePos
    ? 'fixed z-[45]'
    : isDesktop
      ? `fixed right-6 z-[45] ${isImmersive ? 'bottom-6' : 'bottom-6'}`
      : 'fixed bottom-[calc(4.75rem+var(--safe-bottom))] left-1/2 z-[45] -translate-x-1/2';

  return (
    <>
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <div ref={panelRef} style={posStyle} className={anchorClass}>
        {windowMode === 'mini' ? (
          <div className="flex items-center gap-1.5">
            {isDesktop && (
              <button
                ref={handleRef}
                type="button"
                aria-label="拖拽音乐窗口。使用方向键可移动位置。"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onLostPointerCapture={handlePointerEnd}
                onKeyDown={handleKeyMove}
                className={`wb-drag-handle flex h-8 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-slate-950/65 text-white/60 hover:text-white ${dragging ? 'dragging' : ''}`}
              >
                <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <MusicMiniBar
              isForceLockActive={isForceLockActive}
              allowedApps={allowedApps}
              onExpand={() => setWindowMode('expanded')}
              onHide={() => setWindowMode('hidden')}
            />
          </div>
        ) : (
          <div
            role="region"
            aria-label="自习室音乐播放器"
            className="w-[min(calc(100vw-1.5rem),336px)] space-y-3 rounded-3xl border border-white/18 bg-slate-950/78 p-3.5 text-white shadow-2xl backdrop-blur-xl"
          >
            {/* 头部：拖拽把手 + 双源切换 + 折叠/收起 */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                {isDesktop && (
                  <button
                    ref={handleRef}
                    type="button"
                    aria-label="拖拽音乐窗口。使用方向键可移动位置。"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                    onLostPointerCapture={handlePointerEnd}
                    onKeyDown={handleKeyMove}
                    className={`wb-drag-handle flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white ${dragging ? 'dragging' : ''}`}
                  >
                    <GripHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                <div className="inline-flex rounded-xl bg-white/10 p-0.5 text-[11px] font-semibold" role="tablist" aria-label="音源切换">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'local'}
                    onClick={() => setSourceMode('local')}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      sourceMode === 'local' ? 'bg-white text-slate-900 shadow' : 'text-white/75 hover:text-white'
                    }`}
                  >
                    本机曲库
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'external'}
                    onClick={() => setSourceMode('external')}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      sourceMode === 'external' ? 'bg-white text-slate-900 shadow' : 'text-white/75 hover:text-white'
                    }`}
                  >
                    外部音乐
                  </button>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isDesktop && windowPos && (
                  <button
                    type="button"
                    onClick={() => {
                      setWindowPos(null);
                      announce('音乐窗口已重置到默认停靠位');
                    }}
                    aria-label="重置窗口位置"
                    title="重置位置"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-white/60 hover:bg-white/12 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWindowMode('mini')}
                  aria-label="折叠为迷你条"
                  title="折叠迷你条"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-white/70 hover:bg-white/12 hover:text-white"
                >
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setWindowMode('hidden')}
                  aria-label="收起音乐窗口"
                  title="收起"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-white/70 hover:bg-white/12 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {sourceMode === 'local' ? (
              <MusicLocalTab />
            ) : (
              <MusicExternalTab
                isForceLockActive={isForceLockActive}
                allowedApps={allowedApps}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
