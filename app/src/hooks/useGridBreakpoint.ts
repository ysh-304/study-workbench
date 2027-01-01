import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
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
  containerWidth: number;
}

/**
 * 按 viewport >= 768px 区分 wide / compact 双套独立布局，
 * 并通过 ResizeObserver 实时测量容器实际像素宽度以支持比例投影。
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

  return { breakpoint, containerWidth };
}
