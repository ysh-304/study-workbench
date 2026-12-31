import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { getColsForBreakpoint } from '../core/cardGridEngine';
import type { GridBreakpointKey } from '../types/models';

const WIDE_MEDIA_QUERY = '(min-width: 768px)';

function readBreakpoint(): GridBreakpointKey {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'wide';
  }
  return window.matchMedia(WIDE_MEDIA_QUERY).matches ? 'wide' : 'compact';
}

export interface GridBreakpointState {
  breakpoint: GridBreakpointKey;
  cols: number;
  containerWidth: number;
}

/**
 * 监听 viewport 断点（>= 768px 走 12 列 wide，确保 Pad 竖屏 800×1280 保持 12 列）
 * 并用 ResizeObserver 实时测量容器实际像素宽度以精准对齐拖放与辅助线。
 */
export function useGridBreakpoint(
  containerRef: RefObject<HTMLElement | null>,
): GridBreakpointState {
  const [breakpoint, setBreakpoint] = useState<GridBreakpointKey>(readBreakpoint);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(WIDE_MEDIA_QUERY);
    const sync = () => setBreakpoint(mq.matches ? 'wide' : 'compact');
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.floor(el.clientWidth);
      setContainerWidth((prev) => (prev === next ? prev : next));
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        updateWidth();
        return;
      }
      const next = Math.floor(entry.contentRect.width);
      setContainerWidth((prev) => (prev === next ? prev : next));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef]);

  return {
    breakpoint,
    cols: getColsForBreakpoint(breakpoint),
    containerWidth,
  };
}
