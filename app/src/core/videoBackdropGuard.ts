export const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export const VIDEO_STALL_TIMEOUT_MS = 3000;
export const VIDEO_STALL_EXTENDED_TIMEOUT_MS = 10000;

export type PreProbeStatus = 'idle' | 'probing' | 'compatible' | 'incompatible';

export function shouldPreProbeVideo(params: {
  nativeSupported: boolean;
  origin: 'native' | 'folder' | 'local-blob';
  optimized: boolean;
}): boolean {
  return params.nativeSupported && params.origin === 'folder' && !params.optimized;
}

export function computeVideoElementVisibility(params: {
  preProbeStatus: PreProbeStatus;
  hardFailed: boolean;
  ready: boolean;
  hasErrorCard: boolean;
}): {
  shouldMountVideo: boolean;
  isVideoVisible: boolean;
  showThumbFallback: boolean;
} {
  const shouldMountVideo =
    params.preProbeStatus !== 'probing' &&
    params.preProbeStatus !== 'incompatible' &&
    !params.hardFailed;
  const isVideoVisible = shouldMountVideo && params.ready && !params.hasErrorCard;
  return {
    shouldMountVideo,
    isVideoVisible,
    showThumbFallback: !isVideoVisible,
  };
}

export function createStallWatchdog(options: {
  timeoutMs: number;
  isReady: () => boolean;
  onStall: () => void;
}): { cancel: () => void } {
  let cancelled = false;
  const timer = setTimeout(() => {
    if (cancelled) return;
    if (options.isReady()) return;
    options.onStall();
  }, Math.max(0, options.timeoutMs));

  return {
    cancel: () => {
      cancelled = true;
      clearTimeout(timer);
    },
  };
}
