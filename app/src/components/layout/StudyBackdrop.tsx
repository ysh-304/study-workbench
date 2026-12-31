import { useEffect, useMemo, useRef, useState } from 'react';
import { AmbientAudioEngine } from '../../core/ambientAudio';
import { resolveParticlePreset } from '../../core/scenes';
import { TRANSPARENT_VIDEO_POSTER } from '../../core/videoBackdropGuard';
import { resolveActiveBackdrop } from '../../core/wallpapers';
import {
  useStudySurface,
  useThemeSettings,
  useWallpaperLibrary,
} from '../../context/WorkbenchContext';
import { addAppActiveListener } from '../../native/platform';
import { AmbientParticles } from './AmbientParticles';
import { BackdropErrorCard } from './BackdropErrorCard';
import { TranscodeFloatingBar } from './TranscodeFloatingBar';
import { useBackdropVideoGuard } from './useBackdropVideoGuard';

/**
 * 顶层持久化单实例动态背景层（严格保留 WebView `<video>` 确保液态玻璃 backdrop-filter 有效）：
 * 后台/不可见自动暂停视频解码省电，粒子与白噪音仅在自习室界面激活；
 * 快检、超时与报错交互收口于 useBackdropVideoGuard。
 */
export function StudyBackdrop() {
  const { settings } = useThemeSettings();
  const {
    nativeWallpapers,
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    systemWallpaperStatus,
  } = useWallpaperLibrary();
  const isStudySurface = useStudySurface();

  const fs = settings.focusScreen;
  const [appVisible, setAppVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<AmbientAudioEngine | null>(null);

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

  const guard = useBackdropVideoGuard({
    backdrop,
    isStudySurface,
    appVisible,
    focusSceneId: fs.sceneId,
    videoRef,
  });

  useEffect(() => {
    return addAppActiveListener((isActive) => {
      setAppVisible(isActive && (typeof document === 'undefined' ? true : !document.hidden));
    });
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
    let resumeTimer: number | null = null;
    const onLocalMusicStarted = () => {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        audioEngineRef.current?.resumeIfActive();
      }, 250);
    };
    window.addEventListener('swb:local-music-started', onLocalMusicStarted);
    return () => {
      window.removeEventListener('swb:local-music-started', onLocalMusicStarted);
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
    };
  }, []);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !guard.activeVideoUrl || !guard.visibility.shouldMountVideo) return;
    el.muted = true;
    el.playsInline = true;
    if (visible && appVisible) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [appVisible, guard.activeVideoUrl, guard.visibility.shouldMountVideo, visible]);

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
          guard.activeVideoThumbUrl &&
          guard.thumbFailedUrl !== guard.activeVideoThumbUrl && (
            <img
              src={guard.activeVideoThumbUrl}
              alt=""
              onError={() => guard.markThumbFailed(guard.activeVideoThumbUrl)}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                guard.visibility.isVideoVisible ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}

        {backdrop.kind === 'video' && guard.visibility.shouldMountVideo && (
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
            onLoadedData={() => guard.handleVideoReady(backdrop.url)}
            onCanPlay={() => guard.handleVideoReady(backdrop.url)}
            onError={(e) => guard.handleVideoError(e.currentTarget)}
            className={`wb-bg-video absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
              guard.visibility.isVideoVisible ? 'opacity-100' : 'opacity-0'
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
            <div
              className="absolute inset-0"
              style={{ background: backdrop.wallpaper.backgroundCss }}
            />
            <div
              className="wb-aurora-drift absolute -inset-12"
              style={{ background: backdrop.wallpaper.auraCss }}
            />
          </>
        )}

        {backdrop.kind === 'study-scene' && (
          <>
            <div
              className="absolute inset-0"
              style={{ background: backdrop.scene.backgroundCss }}
            />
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

      {guard.videoError && (
        <BackdropErrorCard
          error={guard.videoError}
          onRepair={guard.handleManualRepair}
          onKeepWaiting={guard.handleKeepWaiting}
          onRestoreSolid={guard.handleRestoreSolid}
          onDismiss={guard.handleDismissVideoError}
        />
      )}

      <TranscodeFloatingBar />
    </>
  );
}
