import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VIDEO_STALL_TIMEOUT_MS,
  computeVideoElementVisibility,
  createStallWatchdog,
  shouldPreProbeVideo,
} from './videoBackdropGuard';

describe('videoBackdropGuard', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('pre-probes only unoptimized Android folder videos', () => {
    expect(
      shouldPreProbeVideo({ nativeSupported: true, origin: 'folder', optimized: false }),
    ).toBe(true);
    expect(
      shouldPreProbeVideo({ nativeSupported: true, origin: 'folder', optimized: true }),
    ).toBe(false);
    expect(
      shouldPreProbeVideo({ nativeSupported: true, origin: 'native', optimized: false }),
    ).toBe(false);
    expect(
      shouldPreProbeVideo({ nativeSupported: true, origin: 'local-blob', optimized: false }),
    ).toBe(false);
    expect(
      shouldPreProbeVideo({ nativeSupported: false, origin: 'folder', optimized: false }),
    ).toBe(false);
  });

  it('keeps <video> unmounted during probing/incompatible/hardFailed and hidden until ready', () => {
    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'probing',
        hardFailed: false,
        ready: false,
        hasErrorCard: false,
      }),
    ).toEqual({ shouldMountVideo: false, isVideoVisible: false, showThumbFallback: true });

    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'incompatible',
        hardFailed: true,
        ready: false,
        hasErrorCard: true,
      }),
    ).toEqual({ shouldMountVideo: false, isVideoVisible: false, showThumbFallback: true });

    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'compatible',
        hardFailed: false,
        ready: false,
        hasErrorCard: false,
      }),
    ).toEqual({ shouldMountVideo: true, isVideoVisible: false, showThumbFallback: true });

    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'compatible',
        hardFailed: false,
        ready: true,
        hasErrorCard: false,
      }),
    ).toEqual({ shouldMountVideo: true, isVideoVisible: true, showThumbFallback: false });

    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'compatible',
        hardFailed: false,
        ready: true,
        hasErrorCard: true,
      }),
    ).toEqual({ shouldMountVideo: true, isVideoVisible: false, showThumbFallback: true });

    expect(
      computeVideoElementVisibility({
        preProbeStatus: 'compatible',
        hardFailed: true,
        ready: false,
        hasErrorCard: true,
      }),
    ).toEqual({ shouldMountVideo: false, isVideoVisible: false, showThumbFallback: true });
  });

  it('triggers stall watchdog after 3000ms only when not ready and not cancelled', () => {
    vi.useFakeTimers();

    const onStall = vi.fn();
    let ready = false;
    createStallWatchdog({
      timeoutMs: VIDEO_STALL_TIMEOUT_MS,
      isReady: () => ready,
      onStall,
    });
    vi.advanceTimersByTime(2999);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onStall).toHaveBeenCalledTimes(1);

    const onStallReady = vi.fn();
    ready = true;
    createStallWatchdog({
      timeoutMs: VIDEO_STALL_TIMEOUT_MS,
      isReady: () => ready,
      onStall: onStallReady,
    });
    vi.advanceTimersByTime(5000);
    expect(onStallReady).not.toHaveBeenCalled();

    const onStallCancelled = vi.fn();
    ready = false;
    const wd = createStallWatchdog({
      timeoutMs: VIDEO_STALL_TIMEOUT_MS,
      isReady: () => ready,
      onStall: onStallCancelled,
    });
    vi.advanceTimersByTime(1000);
    wd.cancel();
    vi.advanceTimersByTime(5000);
    expect(onStallCancelled).not.toHaveBeenCalled();
  });
});
