import { useEffect, useRef, useState, type RefObject } from 'react';
import { probeMediaStreamRange, recordLastVideoProbe } from '../../core/mediaProbe';
import { FOLLOW_GLOBAL_SCENE_ID } from '../../core/scenes';
import {
  VIDEO_STALL_EXTENDED_TIMEOUT_MS,
  VIDEO_STALL_TIMEOUT_MS,
  computeVideoElementVisibility,
  createStallWatchdog,
  shouldPreProbeVideo,
  type PreProbeStatus,
} from '../../core/videoBackdropGuard';
import type { ActiveBackdropState } from '../../core/wallpapers';
import { useThemeSettings, useToastActions, useWallpaperLibrary } from '../../context/WorkbenchContext';
import {
  isNativeWallpaperSupported,
  wallpaperBridge,
  type WallpaperCompatProbeResult,
} from '../../native/wallpaperBridge';
import type { TranscodeTargetFormat } from '../../types/models';
import {
  buildMediaErrorState,
  buildPreProbeErrorState,
  buildStallErrorState,
  type VideoErrorState,
} from './backdropVideoHelpers';

export type { VideoErrorState };

interface UseBackdropVideoGuardOptions {
  backdrop: ActiveBackdropState;
  isStudySurface: boolean;
  appVisible: boolean;
  focusSceneId: string;
  videoRef: RefObject<HTMLVideoElement | null>;
}

/**
 * 背景视频保护 Hook：
 * 收口 0.1s 前置快检、3s/10s 加载超时守卫、WebView Range 错误探测与手动修复动作。
 * 严禁冷启动或 onError 静默自动拉起 FFmpeg 转码，彻底杜绝闪退死循环。
 */
export function useBackdropVideoGuard({
  backdrop,
  isStudySurface,
  appVisible,
  focusSceneId,
  videoRef,
}: UseBackdropVideoGuardOptions) {
  const { updateFocusScreen } = useThemeSettings();
  const { selectGlobalWallpaper, transcodeFolderWallpaper, retranscodeNativeWallpaper } =
    useWallpaperLibrary();
  const { pushToast } = useToastActions();

  const [videoError, setVideoError] = useState<VideoErrorState | null>(null);
  const [videoReadyUrl, setVideoReadyUrl] = useState<string | null>(null);
  const [hardFailedUrl, setHardFailedUrl] = useState<string | null>(null);
  const [thumbFailedUrl, setThumbFailedUrl] = useState<string | null>(null);
  const [preProbeState, setPreProbeState] = useState<{
    url: string;
    status: 'probing' | 'compatible' | 'incompatible';
    result: WallpaperCompatProbeResult | null;
  } | null>(null);
  const [stallWaitNonce, setStallWaitNonce] = useState(0);

  const videoReadyUrlRef = useRef<string | null>(null);
  const dismissedUrlsRef = useRef<Set<string>>(new Set());
  const prevVideoUrlRef = useRef<string | null>(null);
  const stallExtendedUrlRef = useRef<string | null>(null);

  const visible = backdrop.kind !== 'none';
  const activeVideoUrl = backdrop.kind === 'video' ? backdrop.url : null;
  const activeVideoOrigin = backdrop.kind === 'video' ? backdrop.origin : null;
  const activeVideoId = backdrop.kind === 'video' ? backdrop.assetId : null;
  const activeVideoTitle = backdrop.kind === 'video' ? backdrop.title : '';
  const activeVideoOptimized = backdrop.kind === 'video' ? backdrop.optimized : false;
  const activeVideoThumbUrl = backdrop.kind === 'video' ? backdrop.thumbUrl ?? null : null;

  const nativeSupported = isNativeWallpaperSupported();
  const needsPreProbe =
    backdrop.kind === 'video' &&
    shouldPreProbeVideo({
      nativeSupported,
      origin: backdrop.origin,
      optimized: backdrop.optimized,
    });

  // 首帧同步守卫：需快检且尚未返回时立即视为 probing，避免先挂载 <video>
  const effectivePreProbeStatus: PreProbeStatus =
    backdrop.kind !== 'video'
      ? 'idle'
      : !needsPreProbe
        ? 'compatible'
        : preProbeState?.url === backdrop.url
          ? preProbeState.status
          : 'probing';

  const hardFailed = activeVideoUrl !== null && hardFailedUrl === activeVideoUrl;
  const isVideoReady = activeVideoUrl !== null && videoReadyUrl === activeVideoUrl;
  const hasErrorCard = activeVideoUrl !== null && videoError?.url === activeVideoUrl;

  const visibility = computeVideoElementVisibility({
    preProbeStatus: effectivePreProbeStatus,
    hardFailed,
    ready: isVideoReady,
    hasErrorCard,
  });

  useEffect(() => {
    if (prevVideoUrlRef.current && prevVideoUrlRef.current !== activeVideoUrl) {
      dismissedUrlsRef.current.delete(prevVideoUrlRef.current);
    }
    prevVideoUrlRef.current = activeVideoUrl;
    videoReadyUrlRef.current = null;
    setVideoReadyUrl(null);
    setHardFailedUrl(null);
    setThumbFailedUrl(null);
    setVideoError(null);
    stallExtendedUrlRef.current = null;
  }, [activeVideoUrl]);

  // 前置 0.1s 快检（仅针对未优化文件夹视频）：明确不兼容时立即弹窗，不再喂给 <video>
  useEffect(() => {
    if (!activeVideoUrl || !activeVideoId || !activeVideoOrigin || !needsPreProbe) return;
    let alive = true;
    const target = {
      url: activeVideoUrl,
      assetId: activeVideoId,
      title: activeVideoTitle,
      origin: activeVideoOrigin,
      optimized: activeVideoOptimized,
      nativeSupported,
    };

    setPreProbeState({ url: target.url, status: 'probing', result: null });
    void wallpaperBridge.probeWallpaperCompatCached(target.assetId, target.url).then((res) => {
      if (!alive) return;
      if (res.found && !res.compatible) {
        setPreProbeState({ url: target.url, status: 'incompatible', result: res });
        setHardFailedUrl(target.url);
        if (dismissedUrlsRef.current.has(target.url)) return;
        setVideoError(buildPreProbeErrorState(target, res));
      } else {
        setPreProbeState({ url: target.url, status: 'compatible', result: res });
      }
    });
    return () => {
      alive = false;
    };
  }, [
    activeVideoId,
    activeVideoOptimized,
    activeVideoOrigin,
    activeVideoTitle,
    activeVideoUrl,
    nativeSupported,
    needsPreProbe,
  ]);

  // 3 秒加载超时守卫（Stall Watchdog）：避免未知问题干等十几秒无反馈
  useEffect(() => {
    if (
      !activeVideoUrl ||
      !activeVideoId ||
      !activeVideoOrigin ||
      !visible ||
      !appVisible ||
      effectivePreProbeStatus !== 'compatible' ||
      hardFailed ||
      isVideoReady ||
      hasErrorCard ||
      dismissedUrlsRef.current.has(activeVideoUrl)
    ) {
      return;
    }

    const target = {
      url: activeVideoUrl,
      assetId: activeVideoId,
      title: activeVideoTitle,
      origin: activeVideoOrigin,
      optimized: activeVideoOptimized,
      nativeSupported,
    };
    const timeoutMs =
      stallExtendedUrlRef.current === target.url
        ? VIDEO_STALL_EXTENDED_TIMEOUT_MS
        : VIDEO_STALL_TIMEOUT_MS;

    const watchdog = createStallWatchdog({
      timeoutMs,
      isReady: () =>
        videoReadyUrlRef.current === target.url || (videoRef.current?.readyState ?? 0) >= 2,
      onStall: () => {
        if (dismissedUrlsRef.current.has(target.url)) return;
        const label =
          timeoutMs === VIDEO_STALL_TIMEOUT_MS ? 'LOAD_TIMEOUT_3S' : 'LOAD_TIMEOUT_EXTENDED';
        const state = buildStallErrorState(target, label, timeoutMs);
        setVideoError(state);
        void probeMediaStreamRange(target.url).then((stream) => {
          recordLastVideoProbe({
            title: target.title,
            kind: 'stall-timeout',
            mediaErrorCode: 0,
            mediaErrorLabel: label,
            codecs: state.codecs,
            stream,
          });
          setVideoError((prev) =>
            prev && prev.url === target.url && prev.kind === 'stall-timeout'
              ? { ...prev, streamProbe: stream }
              : prev,
          );
        });
      },
    });
    return () => watchdog.cancel();
  }, [
    activeVideoId,
    activeVideoOptimized,
    activeVideoOrigin,
    activeVideoTitle,
    activeVideoUrl,
    appVisible,
    effectivePreProbeStatus,
    hardFailed,
    hasErrorCard,
    isVideoReady,
    nativeSupported,
    stallWaitNonce,
    videoRef,
    visible,
  ]);

  const handleVideoReady = (url: string) => {
    videoReadyUrlRef.current = url;
    setVideoReadyUrl(url);
    setVideoError((prev) =>
      prev && prev.url === url && prev.kind === 'stall-timeout' ? null : prev,
    );
  };

  const handleVideoError = (el: HTMLVideoElement) => {
    if (backdrop.kind !== 'video') return;
    const failedUrl = backdrop.url;
    videoReadyUrlRef.current = null;
    setVideoReadyUrl(null);
    setHardFailedUrl(failedUrl);
    if (dismissedUrlsRef.current.has(failedUrl)) return;
    const state = buildMediaErrorState(
      {
        url: failedUrl,
        assetId: backdrop.assetId,
        title: backdrop.title,
        origin: backdrop.origin,
        optimized: backdrop.optimized,
        nativeSupported,
      },
      el.error?.code,
      el.error?.message,
    );
    setVideoError(state);
    void probeMediaStreamRange(failedUrl).then((stream) => {
      recordLastVideoProbe({
        title: state.title,
        kind: 'media-error',
        mediaErrorCode: state.code,
        mediaErrorLabel: state.label,
        codecs: state.codecs,
        stream,
      });
      setVideoError((prev) =>
        prev && prev.url === failedUrl && prev.kind === 'media-error'
          ? { ...prev, streamProbe: stream }
          : prev,
      );
    });
  };

  const handleManualRepair = (targetFormat: TranscodeTargetFormat) => {
    if (!videoError) return;
    const target = videoError;
    const force = targetFormat === 'webm' || target.optimized || target.origin === 'native';
    dismissedUrlsRef.current.delete(target.url);
    setHardFailedUrl(null);
    setVideoError(null);
    pushToast(
      targetFormat === 'webm'
        ? `正在独立进程将「${target.title}」转为 WebM (VP8)…`
        : force
          ? `正在强制用 FFmpeg 重转「${target.title}」为 H.264 Main@4.0…`
          : `正在启动独立进程修复「${target.title}」…`,
      'info',
    );
    if (target.origin === 'native') {
      void retranscodeNativeWallpaper(target.assetId, { force: true, targetFormat }).then(
        (updated) => {
          if (updated) {
            pushToast(
              `「${target.title}」已强制重转为 ${targetFormat.toUpperCase()} 并刷新`,
              'success',
            );
          }
        },
      );
      return;
    }
    void transcodeFolderWallpaper(target.assetId, { force, targetFormat }).then((repaired) => {
      if (repaired) {
        const fmtTag = (repaired.format ?? targetFormat).toUpperCase();
        pushToast(
          repaired.cached
            ? `已切换「${target.title}」至 ${fmtTag} 缓存版本`
            : `「${target.title}」已完成 ${fmtTag} 转码修复并刷新`,
          'success',
        );
      }
    });
  };

  const handleRestoreSolid = () => {
    const target = videoError;
    setVideoError(null);
    if (
      target &&
      isStudySurface &&
      focusSceneId !== FOLLOW_GLOBAL_SCENE_ID &&
      focusSceneId === target.assetId
    ) {
      void updateFocusScreen({ sceneId: 'study-snow' });
      pushToast('已恢复自习室默认内置场景', 'info');
    } else {
      void selectGlobalWallpaper('none', '');
      pushToast('已恢复纯色壁纸', 'info');
    }
  };

  const handleKeepWaiting = () => {
    if (!videoError) return;
    stallExtendedUrlRef.current = videoError.url;
    setVideoError(null);
    setStallWaitNonce((n) => n + 1);
  };

  const handleDismissVideoError = () => {
    if (videoError) {
      dismissedUrlsRef.current.add(videoError.url);
      setHardFailedUrl(videoError.url);
    }
    setVideoError(null);
  };

  return {
    activeVideoUrl,
    activeVideoThumbUrl,
    thumbFailedUrl,
    markThumbFailed: setThumbFailedUrl,
    visibility,
    videoError,
    handleVideoReady,
    handleVideoError,
    handleManualRepair,
    handleRestoreSolid,
    handleKeepWaiting,
    handleDismissVideoError,
  };
}
