import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AmbientAudioEngine } from '../../core/ambientAudio';
import { resolveParticlePreset } from '../../core/scenes';
import { resolveActiveBackdrop } from '../../core/wallpapers';
import { useWorkbench } from '../../context/WorkbenchContext';
import { AmbientParticles } from './AmbientParticles';

/**
 * 顶层持久化单实例动态背景层：
 * - 统一仲裁「全局壁纸」与「沉浸自习室独立覆盖场景」，绝不双层叠加重复解码；
 * - 兼容 Android 系统动态壁纸（Wallpaper Engine）透明透传、公共文件夹/本地循环视频（mp4/webm/mov/mkv）、
 *   动图（gif/webp）以及带柔和 GPU 流光的内置轻量壁纸；
 * - 页面不可见或切入后台自动暂停视频解码省电，粒子与白噪音仅在自习室界面激活。
 */
export function StudyBackdrop() {
  const {
    activeModule,
    isImmersive,
    settings,
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    systemWallpaperStatus,
    pushToast,
  } = useWorkbench();
  const fs = settings.focusScreen;
  const isStudySurface = activeModule === 'focus' || isImmersive;

  const [appVisible, setAppVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<AmbientAudioEngine | null>(null);
  const videoErrorNotifiedRef = useRef<string>('');

  const backdrop = useMemo(
    () =>
      resolveActiveBackdrop({
        isStudySurface,
        focusSceneId: fs.sceneId,
        focusOverlayDim: fs.overlayDim,
        globalWallpaper: settings.wallpaper,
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

  const dimOpacity =
    backdrop.kind === 'none' ? 0 : Math.min(0.75, Math.max(0, backdrop.dim));

  return (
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
          onError={() => {
            if (videoErrorNotifiedRef.current !== backdrop.url) {
              videoErrorNotifiedRef.current = backdrop.url;
              pushToast('该动态视频格式暂无法在当前设备解码，建议转码为 H.264 MP4', 'error');
            }
          }}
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
  );
}
