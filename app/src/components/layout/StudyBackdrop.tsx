import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { AmbientAudioEngine } from '../../core/ambientAudio';
import {
  probeMediaStreamRange,
  probeWebViewCodecSupport,
  recordLastVideoProbe,
  type CodecSupportReport,
  type StreamRangeProbeResult,
} from '../../core/mediaProbe';
import { FOLLOW_GLOBAL_SCENE_ID, resolveParticlePreset } from '../../core/scenes';
import { describeVideoMediaError, resolveActiveBackdrop } from '../../core/wallpapers';
import {
  useStudySurface,
  useThemeWallpaper,
  useToastActions,
  useTranscodeProgress,
} from '../../context/WorkbenchContext';
import {
  TRANSPARENT_VIDEO_POSTER,
  VIDEO_STALL_EXTENDED_TIMEOUT_MS,
  VIDEO_STALL_TIMEOUT_MS,
  computeVideoElementVisibility,
  createStallWatchdog,
  shouldPreProbeVideo,
  type PreProbeStatus,
} from '../../core/videoBackdropGuard';
import {
  isNativeWallpaperSupported,
  wallpaperBridge,
  type WallpaperCompatProbeResult,
} from '../../native/wallpaperBridge';
import type { TranscodeTargetFormat } from '../../types/models';
import { AmbientParticles } from './AmbientParticles';

interface VideoErrorState {
  kind: 'media-error' | 'preprobe-incompatible' | 'stall-timeout';
  url: string;
  assetId: string;
  title: string;
  origin: 'native' | 'folder' | 'local-blob';
  optimized: boolean;
  label: string;
  code: number;
  detail: string;
  canRepair: boolean;
  codecs: CodecSupportReport;
  streamProbe: StreamRangeProbeResult | null;
  probeResult?: WallpaperCompatProbeResult | null;
}

/** 独立订阅转码进度的轻量浮条，确保进度高频刷新不会触发 StudyBackdrop <video> 重渲染 */
function TranscodeFloatingBar() {
  const progress = useTranscodeProgress();
  const { cancelTranscode } = useThemeWallpaper();

  if (
    !progress ||
    progress.phase === 'done' ||
    progress.phase === 'cancelled' ||
    progress.phase === 'error'
  ) {
    return null;
  }

  return (
    <div
      className="fixed bottom-20 left-1/2 z-[80] flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 items-center gap-3 rounded-2xl border border-border-subtle bg-card/90 px-3.5 py-2.5 text-xs text-txt shadow-xl backdrop-blur-md md:bottom-6"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-semibold">{progress.message}</span>
          <span className="shrink-0 font-bold text-accent tabular-nums">{progress.percent}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={() => void cancelTranscode()}
        aria-label="取消视频转码"
        className="shrink-0 rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-rose-500"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * 顶层持久化单实例动态背景层（严格保留 WebView <video> 确保液态玻璃 backdrop-filter 有效）：
 * - 严禁冷启动或 <video onError> 静默自动拉起 FFmpeg 转码，彻底杜绝闪退死循环；
 * - 播放失败时展示非阻塞操作浮卡（保留真实 MediaError 错误码），仅在用户主动点击「转码修复」时启动独立子进程转码；
 * - 后台/不可见自动暂停视频解码省电，粒子与白噪音仅在自习室界面激活。
 */
export function StudyBackdrop() {
  const {
    settings,
    nativeWallpapers,
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    systemWallpaperStatus,
    selectGlobalWallpaper,
    updateFocusScreen,
    transcodeFolderWallpaper,
    retranscodeNativeWallpaper,
  } = useThemeWallpaper();
  const isStudySurface = useStudySurface();
  const { pushToast } = useToastActions();

  const fs = settings.focusScreen;
  const [appVisible, setAppVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );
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

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoReadyUrlRef = useRef<string | null>(null);
  const audioEngineRef = useRef<AmbientAudioEngine | null>(null);
  const dismissedUrlsRef = useRef<Set<string>>(new Set());
  const prevVideoUrlRef = useRef<string | null>(null);
  const stallExtendedUrlRef = useRef<string | null>(null);

  const backdrop = useMemo(
    () =>
      resolveActiveBackdrop({
        isStudySurface,
        focusSceneId: fs.sceneId,
        focusOverlayDim: fs.overlayDim,
        globalWallpaper: settings.wallpaper,
        nativeWallpapers,
        mediaBlobs,
        mediaUrlMap,
        folderWallpapers,
        nativePassthroughSupported: systemWallpaperStatus.supported,
      }),
    [
      folderWallpapers,
      fs.overlayDim,
      fs.sceneId,
      isStudySurface,
      mediaBlobs,
      mediaUrlMap,
      nativeWallpapers,
      settings.wallpaper,
      systemWallpaperStatus.supported,
    ],
  );

  const visible = backdrop.kind !== 'none';
  const particlePreset = useMemo(
    () => resolveParticlePreset(fs.sceneId, fs.particleOverride),
    [fs.particleOverride, fs.sceneId],
  );

  const customAudioUrl = useMemo(() => {
    if (!fs.ambientSound.startsWith('custom:')) return null;
    return mediaUrlMap.get(fs.ambientSound) ?? null;
  }, [fs.ambientSound, mediaUrlMap]);

  useEffect(() => {
    const onVisibility = () => setAppVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    if (!Capacitor.isNativePlatform()) {
      return () => document.removeEventListener('visibilitychange', onVisibility);
    }
    const subPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      setAppVisible(isActive && !document.hidden);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void subPromise.then((h) => h.remove());
    };
  }, []);

  useEffect(() => {
    const engine = audioEngineRef.current ?? new AmbientAudioEngine();
    audioEngineRef.current = engine;
    engine.sync({
      active: isStudySurface && appVisible && fs.ambientSound !== 'none',
      soundId: fs.ambientSound,
      sceneId: fs.sceneId,
      volume: fs.ambientVolume,
      customUrl: customAudioUrl,
    });
  }, [appVisible, customAudioUrl, fs.ambientSound, fs.ambientVolume, fs.sceneId, isStudySurface]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    };
  }, []);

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
    if (!activeVideoUrl || !activeVideoId || !activeVideoOrigin || !needsPreProbe) {
      return;
    }
    let alive = true;
    const targetUrl = activeVideoUrl;
    const targetId = activeVideoId;
    const targetTitle = activeVideoTitle;
    const targetOrigin = activeVideoOrigin;

    setPreProbeState({ url: targetUrl, status: 'probing', result: null });
    void wallpaperBridge.probeWallpaperCompatCached(targetId, targetUrl).then((res) => {
      if (!alive) return;
      if (res.found && !res.compatible) {
        setPreProbeState({ url: targetUrl, status: 'incompatible', result: res });
        setHardFailedUrl(targetUrl);
        if (dismissedUrlsRef.current.has(targetUrl)) return;
        const codecs = probeWebViewCodecSupport();
        const reason = res.reason || '检测到编码或封装不受 WebView 兼容，需转码优化';
        recordLastVideoProbe({
          title: targetTitle,
          kind: 'preprobe-incompatible',
          mediaErrorCode: 0,
          mediaErrorLabel: 'PRE_PROBE_INCOMPATIBLE',
          preProbeReason: reason,
          preProbeElapsedMs: res.elapsedMs,
          codecs,
          stream: null,
        });
        setVideoError({
          kind: 'preprobe-incompatible',
          url: targetUrl,
          assetId: targetId,
          title: targetTitle,
          origin: targetOrigin,
          optimized: activeVideoOptimized,
          label: res.videoMime || '需转码优化',
          code: 0,
          detail: reason,
          canRepair: nativeSupported && (targetOrigin === 'folder' || targetOrigin === 'native'),
          codecs,
          streamProbe: null,
          probeResult: res,
        });
      } else {
        setPreProbeState({ url: targetUrl, status: 'compatible', result: res });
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

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeVideoUrl || !visibility.shouldMountVideo) return;
    el.muted = true;
    el.playsInline = true;
    if (visible && appVisible) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [activeVideoUrl, appVisible, visibility.shouldMountVideo, visible]);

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

    const targetUrl = activeVideoUrl;
    const targetId = activeVideoId;
    const targetTitle = activeVideoTitle;
    const targetOrigin = activeVideoOrigin;
    const timeoutMs =
      stallExtendedUrlRef.current === targetUrl
        ? VIDEO_STALL_EXTENDED_TIMEOUT_MS
        : VIDEO_STALL_TIMEOUT_MS;

    const watchdog = createStallWatchdog({
      timeoutMs,
      isReady: () =>
        videoReadyUrlRef.current === targetUrl || (videoRef.current?.readyState ?? 0) >= 2,
      onStall: () => {
        if (dismissedUrlsRef.current.has(targetUrl)) return;
        const codecs = probeWebViewCodecSupport();
        const canRepair =
          nativeSupported && (targetOrigin === 'folder' || targetOrigin === 'native');
        const label =
          timeoutMs === VIDEO_STALL_TIMEOUT_MS ? 'LOAD_TIMEOUT_3S' : 'LOAD_TIMEOUT_EXTENDED';
        const sec = Math.round(timeoutMs / 1000);
        setVideoError({
          kind: 'stall-timeout',
          url: targetUrl,
          assetId: targetId,
          title: targetTitle,
          origin: targetOrigin,
          optimized: activeVideoOptimized,
          label,
          code: 0,
          detail: `加载超过 ${sec} 秒仍未出首帧（可能编码不兼容或容器尾部索引异常）`,
          canRepair,
          codecs,
          streamProbe: null,
        });
        recordLastVideoProbe({
          title: targetTitle,
          kind: 'stall-timeout',
          mediaErrorCode: 0,
          mediaErrorLabel: label,
          codecs,
          stream: null,
        });
        void probeMediaStreamRange(targetUrl).then((stream) => {
          recordLastVideoProbe({
            title: targetTitle,
            kind: 'stall-timeout',
            mediaErrorCode: 0,
            mediaErrorLabel: label,
            codecs,
            stream,
          });
          setVideoError((prev) =>
            prev && prev.url === targetUrl && prev.kind === 'stall-timeout'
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
    const failedTitle = backdrop.title;
    videoReadyUrlRef.current = null;
    setVideoReadyUrl(null);
    setHardFailedUrl(failedUrl);
    if (dismissedUrlsRef.current.has(failedUrl)) return;
    const errInfo = describeVideoMediaError(el.error?.code, el.error?.message);
    const codecs = probeWebViewCodecSupport();
    const canRepair =
      nativeSupported && (backdrop.origin === 'folder' || backdrop.origin === 'native');

    setVideoError({
      kind: 'media-error',
      url: failedUrl,
      assetId: backdrop.assetId,
      title: failedTitle,
      origin: backdrop.origin,
      optimized: backdrop.optimized,
      label: errInfo.label,
      code: errInfo.code,
      detail: errInfo.detail,
      canRepair,
      codecs,
      streamProbe: null,
    });

    recordLastVideoProbe({
      title: failedTitle,
      kind: 'media-error',
      mediaErrorCode: errInfo.code,
      mediaErrorLabel: errInfo.label,
      codecs,
      stream: null,
    });

    void probeMediaStreamRange(failedUrl).then((stream) => {
      recordLastVideoProbe({
        title: failedTitle,
        kind: 'media-error',
        mediaErrorCode: errInfo.code,
        mediaErrorLabel: errInfo.label,
        codecs,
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
      fs.sceneId !== FOLLOW_GLOBAL_SCENE_ID &&
      fs.sceneId === target.assetId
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

  const dimOpacity = backdrop.kind === 'none' ? 0 : Math.min(0.75, Math.max(0, backdrop.dim));

  return (
    <>
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-300 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {backdrop.kind === 'video' &&
          activeVideoThumbUrl &&
          thumbFailedUrl !== activeVideoThumbUrl && (
            <img
              src={activeVideoThumbUrl}
              alt=""
              onError={() => setThumbFailedUrl(activeVideoThumbUrl)}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                visibility.isVideoVisible ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}

        {backdrop.kind === 'video' && visibility.shouldMountVideo && (
          <video
            key={backdrop.url}
            ref={videoRef}
            src={backdrop.url}
            poster={TRANSPARENT_VIDEO_POSTER}
            muted
            loop
            playsInline
            autoPlay={appVisible}
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onLoadedData={() => handleVideoReady(backdrop.url)}
            onCanPlay={() => handleVideoReady(backdrop.url)}
            onError={(e) => handleVideoError(e.currentTarget)}
            className={`wb-bg-video absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
              visibility.isVideoVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {backdrop.kind === 'image' && (
          <img
            key={backdrop.url}
            src={backdrop.url}
            alt=""
            className="h-full w-full object-cover"
          />
        )}

        {backdrop.kind === 'builtin-theme' && (
          <>
            <div className="absolute inset-0" style={{ background: backdrop.wallpaper.backgroundCss }} />
            <div
              className="wb-aurora-drift absolute -inset-12"
              style={{ background: backdrop.wallpaper.auraCss }}
            />
          </>
        )}

        {backdrop.kind === 'study-scene' && (
          <>
            <div className="absolute inset-0" style={{ background: backdrop.scene.backgroundCss }} />
            <div className="absolute inset-0" style={{ background: backdrop.scene.glowCss }} />
          </>
        )}

        {backdrop.kind === 'system-live' && backdrop.previewFallback && (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 24% 20%, rgba(56,189,248,0.34), transparent 52%), radial-gradient(ellipse at 78% 76%, rgba(168,85,247,0.28), transparent 54%), linear-gradient(155deg, #061026 0%, #10214a 52%, #1a2452 100%)',
              }}
            />
            <div
              className="wb-aurora-drift absolute -inset-12"
              style={{
                background:
                  'radial-gradient(circle at 65% 30%, rgba(96,165,250,0.24), transparent 45%), radial-gradient(circle at 28% 74%, rgba(251,191,36,0.16), transparent 46%)',
              }}
            />
          </>
        )}

        <AmbientParticles preset={particlePreset} active={isStudySurface && appVisible} />

        {visible && dimOpacity > 0 && (
          <div
            className="absolute inset-0 transition-opacity duration-200"
            style={{ backgroundColor: `rgba(8, 12, 24, ${dimOpacity})` }}
          />
        )}
      </div>

      {videoError && (
        <div
          role="alert"
          className="pointer-events-auto fixed bottom-20 left-1/2 z-[78] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 space-y-2.5 rounded-2xl border border-amber-500/40 bg-card/95 p-3.5 text-xs text-txt shadow-2xl backdrop-blur-md md:bottom-6"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-bold text-txt">
                {videoError.kind === 'preprobe-incompatible'
                  ? '前置快检：视频需转码优化'
                  : videoError.kind === 'stall-timeout'
                    ? '动态壁纸加载超时'
                    : '动态壁纸无法播放'}
              </div>
              <div className="break-words text-[11px] leading-relaxed text-txt-secondary">
                「{videoError.title}」{videoError.detail}
                <span className="ml-1 inline-block rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-amber-600 dark:text-amber-400">
                  {videoError.label}
                </span>
              </div>
              <div className="rounded-lg bg-elevated/80 px-2 py-1.5 font-mono text-[10px] leading-snug text-txt-muted break-all">
                {videoError.kind === 'preprobe-incompatible' && videoError.probeResult ? (
                  <span>
                    快检耗时 {videoError.probeResult.elapsedMs}ms
                    {videoError.probeResult.width > 0
                      ? ` · ${videoError.probeResult.width}×${videoError.probeResult.height}`
                      : ''}
                    {videoError.probeResult.frameRate > 0
                      ? ` @ ${Math.round(videoError.probeResult.frameRate)}fps`
                      : ''}
                    {' · 已跳过播放器慢等待'}
                  </span>
                ) : videoError.streamProbe ? (
                  videoError.streamProbe.error ? (
                    <span>流探测异常: {videoError.streamProbe.error}</span>
                  ) : (
                    <span>
                      HTTP {videoError.streamProbe.status} · {videoError.streamProbe.contentType || '-'} ·{' '}
                      {videoError.streamProbe.bytesReceived}B · {videoError.streamProbe.magicLabel}
                      {videoError.streamProbe.headHex ? ` [${videoError.streamProbe.headHex.slice(0, 23)}]` : ''}
                    </span>
                  )
                ) : (
                  <span>正在探测视频流响应与魔数…</span>
                )}
                <div className="mt-0.5">
                  解码能力: H.264={videoError.codecs.h264Main}/{videoError.codecs.h264Baseline} · VP8={videoError.codecs.webmVp8}
                </div>
              </div>
              <div className="text-[11px] text-txt-muted">
                已停止自动转码以防止闪退。完整报告可在「设置 → 查看异常诊断」复制。
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {videoError.canRepair && (
              <>
                <button
                  type="button"
                  onClick={() => handleManualRepair('mp4')}
                  className={`wb-btn h-8 px-3 text-xs ${
                    videoError.codecs.recommendedFormat === 'webm'
                      ? 'wb-btn-outline'
                      : 'wb-btn-primary'
                  }`}
                >
                  {videoError.optimized || videoError.origin === 'native'
                    ? '强制 FFmpeg 重转'
                    : '转码修复'}
                </button>
                <button
                  type="button"
                  onClick={() => handleManualRepair('webm')}
                  className={`wb-btn h-8 px-3 text-xs ${
                    videoError.codecs.recommendedFormat === 'webm'
                      ? 'wb-btn-primary'
                      : 'wb-btn-outline'
                  }`}
                >
                  转为 WebM
                </button>
              </>
            )}
            {videoError.kind === 'stall-timeout' && (
              <button
                type="button"
                onClick={handleKeepWaiting}
                className="wb-btn wb-btn-outline h-8 px-3 text-xs"
              >
                继续等待
              </button>
            )}
            <button
              type="button"
              onClick={handleRestoreSolid}
              className="wb-btn wb-btn-outline h-8 px-3 text-xs"
            >
              恢复纯色壁纸
            </button>
            <button
              type="button"
              onClick={handleDismissVideoError}
              className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
            >
              暂不处理
            </button>
          </div>
        </div>
      )}

      <TranscodeFloatingBar />
    </>
  );
}
