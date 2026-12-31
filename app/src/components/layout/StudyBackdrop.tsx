import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Loader2, X } from 'lucide-react';
import { AmbientAudioEngine } from '../../core/ambientAudio';
import { resolveParticlePreset } from '../../core/scenes';
import { describeVideoMediaError, resolveActiveBackdrop } from '../../core/wallpapers';
import {
  useStudySurface,
  useThemeWallpaper,
  useToastActions,
  useTranscodeProgress,
} from '../../context/WorkbenchContext';
import { isNativeWallpaperSupported } from '../../native/wallpaperBridge';
import { AmbientParticles } from './AmbientParticles';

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
 * - 仅订阅 ThemeWallpaperContext 与 StudySurface boolean 切片，写笔记/点待办/弹 Toast/转码进度刷新时零重渲染；
 * - Android 端文件夹/MPKG 视频出现解码失败（MEDIA_ERR_DECODE / SRC_NOT_SUPPORTED）时自动触发原生 FFmpeg 修复并热切换重播（每条最多 1 次）；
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
    transcodeFolderWallpaper,
  } = useThemeWallpaper();
  const isStudySurface = useStudySurface();
  const { pushToast } = useToastActions();

  const fs = settings.focusScreen;
  const [appVisible, setAppVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<AmbientAudioEngine | null>(null);
  const videoErrorNotifiedRef = useRef<string>('');
  const autoRepairAttemptedRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeVideoUrl) return;
    el.muted = true;
    el.playsInline = true;
    if (visible && appVisible) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [activeVideoUrl, appVisible, visible]);

  const handleVideoError = (el: HTMLVideoElement) => {
    if (backdrop.kind !== 'video') return;
    const errInfo = describeVideoMediaError(el.error?.code, el.error?.message);

    // Android 端文件夹/MPKG 视频解码失败：自动触发一次 FFmpeg 转码修复并热切换重播
    if (
      isNativeWallpaperSupported() &&
      backdrop.origin === 'folder' &&
      !backdrop.optimized &&
      errInfo.shouldAutoRepair &&
      !autoRepairAttemptedRef.current.has(backdrop.assetId)
    ) {
      autoRepairAttemptedRef.current.add(backdrop.assetId);
      pushToast(`检测到「${backdrop.title}」编码不兼容（${errInfo.label}），正在自动转码修复…`, 'info');
      void transcodeFolderWallpaper(backdrop.assetId).then((repaired) => {
        if (repaired) {
          pushToast(
            repaired.cached
              ? `已切换「${backdrop.title}」至缓存优化版本`
              : `「${backdrop.title}」已完成转码修复并恢复播放`,
            'success',
          );
        }
      });
      return;
    }

    const notifyKey = `${backdrop.url}#${errInfo.code}`;
    if (videoErrorNotifiedRef.current !== notifyKey) {
      videoErrorNotifiedRef.current = notifyKey;
      const hint = isNativeWallpaperSupported()
        ? '可删除后重新导入触发 FFmpeg 自动转码'
        : 'Web 预览端暂不支持自动转码，请使用 H.264 8-bit MP4';
      pushToast(`「${backdrop.title}」${errInfo.detail}，${hint}`, 'error');
    }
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
        {backdrop.kind === 'video' && (
          <video
            key={backdrop.url}
            ref={videoRef}
            src={backdrop.url}
            muted
            loop
            playsInline
            autoPlay={appVisible}
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onError={(e) => handleVideoError(e.currentTarget)}
            className="h-full w-full object-cover"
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

      <TranscodeFloatingBar />
    </>
  );
}
