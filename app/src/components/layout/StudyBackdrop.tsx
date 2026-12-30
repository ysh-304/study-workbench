import { useEffect, useMemo, useRef } from 'react';
import { AmbientAudioEngine } from '../../core/ambientAudio';
import { getSceneById, resolveParticlePreset } from '../../core/scenes';
import { useWorkbench } from '../../context/WorkbenchContext';
import { AmbientParticles } from './AmbientParticles';

/** 顶层持久化沉浸背景层：在专注自习室或沉浸全屏态显示并驱动 Canvas 微粒与白噪音，其余页面自动休眠 */
export function StudyBackdrop() {
  const { activeModule, isImmersive, settings, mediaBlobs, mediaUrlMap } = useWorkbench();
  const fs = settings.focusScreen;
  const visible = activeModule === 'focus' || isImmersive;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<AmbientAudioEngine | null>(null);

  const customWallpaper = useMemo(() => {
    if (!fs.sceneId.startsWith('custom:')) return null;
    return mediaBlobs.find((m) => m.id === fs.sceneId) ?? null;
  }, [fs.sceneId, mediaBlobs]);

  const customWallpaperUrl = customWallpaper ? mediaUrlMap.get(customWallpaper.id) ?? null : null;
  const builtinScene = useMemo(() => getSceneById(fs.sceneId), [fs.sceneId]);
  const particlePreset = useMemo(
    () => resolveParticlePreset(fs.sceneId, fs.particleOverride),
    [fs.particleOverride, fs.sceneId],
  );

  const customAudioUrl = useMemo(() => {
    if (!fs.ambientSound.startsWith('custom:')) return null;
    return mediaUrlMap.get(fs.ambientSound) ?? null;
  }, [fs.ambientSound, mediaUrlMap]);

  useEffect(() => {
    const engine = audioEngineRef.current ?? new AmbientAudioEngine();
    audioEngineRef.current = engine;
    engine.sync({
      active: visible && fs.ambientSound !== 'none',
      soundId: fs.ambientSound,
      sceneId: fs.sceneId,
      volume: fs.ambientVolume,
      customUrl: customAudioUrl,
    });
  }, [customAudioUrl, fs.ambientSound, fs.ambientVolume, fs.sceneId, visible]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (visible) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [customWallpaperUrl, visible]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {customWallpaper?.kind === 'wallpaper-video' && customWallpaperUrl ? (
        <video
          ref={videoRef}
          src={customWallpaperUrl}
          muted
          loop
          playsInline
          autoPlay={visible}
          className="h-full w-full object-cover"
        />
      ) : customWallpaper?.kind === 'wallpaper-image' && customWallpaperUrl ? (
        <img
          src={customWallpaperUrl}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <>
          <div className="absolute inset-0" style={{ background: builtinScene.backgroundCss }} />
          <div className="absolute inset-0" style={{ background: builtinScene.glowCss }} />
        </>
      )}

      <AmbientParticles preset={particlePreset} active={visible} />

      <div
        className="absolute inset-0 transition-opacity duration-200"
        style={{ backgroundColor: `rgba(8, 12, 24, ${Math.min(0.65, Math.max(0, fs.overlayDim))})` }}
      />
    </div>
  );
}
