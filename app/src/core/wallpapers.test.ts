import { describe, expect, it } from 'vitest';
import type { FolderWallpaperItem, MediaBlobRecord, NativeWallpaperItem } from '../types/models';
import {
  BUILTIN_THEME_WALLPAPERS,
  DEFAULT_WALLPAPER_SETTINGS,
  FOLLOW_GLOBAL_SCENE_ID,
  applyTranscodeCrashRecovery,
  describeGlobalWallpaper,
  describeVideoMediaError,
  filterWallpaperItems,
  getOriginBadgeLabel,
  guessMimeType,
  inferWallpaperMediaKind,
  isGifMedia,
  isMpkgFile,
  normalizeWallpaperSettings,
  resolveActiveBackdrop,
} from './wallpapers';
import { createDefaultSettings } from '../db/defaults';
import { resolveParticlePreset } from './scenes';

describe('wallpaper core helpers', () => {
  it('normalizes out-of-range settings and invalid sources without favorites', () => {
    const normalized = normalizeWallpaperSettings({
      source: 'invalid-source' as never,
      selectedId: 'wp-deep-glint',
      backdropDim: 5,
      glassBlurPx: -10,
      glassOpacity: 0.05,
      reduceBlur: true,
    });
    expect(normalized.source).toBe('none');
    expect(normalized.backdropDim).toBe(0.75);
    expect(normalized.glassBlurPx).toBe(0);
    expect(normalized.glassOpacity).toBe(0.28);
    expect(normalized.reduceBlur).toBe(true);
    expect('favorites' in normalized).toBe(false);
  });

  it('infers extended dynamic video, gif, image, and mpkg package formats', () => {
    expect(inferWallpaperMediaKind('your-name.MP4', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('loop.webm', 'application/octet-stream')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('clip.mov', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('scene.mkv', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('phone.3gp', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('stream.ogv', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('anim.gif', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('anim.apng', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('pic.heic', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('hero.webp', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('photo', 'video/mp4')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('photo.png', 'image/png')).toBe('wallpaper-image');

    expect(isMpkgFile('scene.MPKG')).toBe(true);
    expect(isMpkgFile('scene.pkg')).toBe(true);
    expect(isMpkgFile('scene.mp4')).toBe(false);
    expect(isGifMedia('loop.GIF', '')).toBe(true);
    expect(isGifMedia('blob', 'image/gif')).toBe(true);
    expect(guessMimeType('loop.mkv', 'video')).toBe('video/x-matroska');
    expect(guessMimeType('cover.jfif', 'image')).toBe('image/jpeg');
    expect(getOriginBadgeLabel('mpkg-video')).toBe('MPKG 视频');
    expect(getOriginBadgeLabel('mpkg-gif')).toBe('MPKG 动图');
    expect(getOriginBadgeLabel('folder-gif')).toBe('GIF 动图');
  });

  it('filters catalog by tab and query without favorites tab', () => {
    const items = [
      { title: '深海微光', category: 'builtin' as const },
      { title: '你的名字', category: 'folder' as const },
      { title: '本地雨夜', category: 'local' as const },
    ];
    expect(filterWallpaperItems(items, 'all', '')).toHaveLength(3);
    expect(filterWallpaperItems(items, 'folder', '名字')).toHaveLength(1);
    expect(filterWallpaperItems(items, 'local', '雨夜')).toEqual([items[2]]);
    expect(filterWallpaperItems(items, 'system', '')).toEqual([]);
  });

  it('resolves two-layer backdrop arbitration cleanly without double layers or broken links', () => {
    const localVideo: MediaBlobRecord = {
      id: 'custom:wallpaper-video:v1',
      kind: 'wallpaper-video',
      name: '海浪循环',
      mimeType: 'video/mp4',
      sizeBytes: 1024,
      blob: new Blob([]),
      createdAt: 1,
    };
    const folderVideo: FolderWallpaperItem = {
      id: '0123456789abcdef0123',
      folderId: 'f1',
      title: '你的名字',
      mediaKind: 'video',
      originTag: 'mpkg-video',
      mediaUrl: 'http://127.0.0.1:12345/media/0123456789abcdef0123?token=tok',
      thumbUrl: null,
      sizeBytes: 2048,
    };
    const urlMap = new Map([[localVideo.id, 'blob:local-video']]);

    expect(
      resolveActiveBackdrop({
        isStudySurface: false,
        focusSceneId: 'study-snow',
        focusOverlayDim: 0.16,
        globalWallpaper: DEFAULT_WALLPAPER_SETTINGS,
        mediaBlobs: [localVideo],
        mediaUrlMap: urlMap,
        folderWallpapers: [folderVideo],
        nativePassthroughSupported: true,
      }),
    ).toEqual({ kind: 'none' });

    const builtinRes = resolveActiveBackdrop({
      isStudySurface: false,
      focusSceneId: 'study-snow',
      focusOverlayDim: 0.16,
      globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'builtin', selectedId: 'wp-twilight-glow' },
      mediaBlobs: [],
      mediaUrlMap: new Map(),
      folderWallpapers: [],
      nativePassthroughSupported: false,
    });
    expect(builtinRes.kind).toBe('builtin-theme');

    expect(
      resolveActiveBackdrop({
        isStudySurface: true,
        focusSceneId: FOLLOW_GLOBAL_SCENE_ID,
        focusOverlayDim: 0.2,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'folder', selectedId: folderVideo.id, backdropDim: 0.35 },
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [folderVideo],
        nativePassthroughSupported: true,
      }),
    ).toEqual({
      kind: 'video',
      url: folderVideo.mediaUrl,
      thumbUrl: null,
      dim: 0.35,
      title: '你的名字',
      origin: 'folder',
      assetId: folderVideo.id,
      optimized: false,
    });

    const nativeVideo: NativeWallpaperItem = {
      id: 'nw_0123456789abcdef',
      title: '原生转码视频',
      mediaKind: 'video',
      originTag: 'mpkg-video',
      mimeType: 'video/mp4',
      mediaUrl: 'http://127.0.0.1:12345/media/nw_0123456789abcdef?token=tok',
      thumbUrl: 'http://127.0.0.1:12345/thumb/nw_0123456789abcdef?token=tok',
      sizeBytes: 4096,
      optimized: true,
      createdAt: 100,
    };

    expect(
      resolveActiveBackdrop({
        isStudySurface: false,
        focusSceneId: 'study-snow',
        focusOverlayDim: 0.16,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'local', selectedId: nativeVideo.id, backdropDim: 0.25 },
        nativeWallpapers: [nativeVideo],
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }),
    ).toEqual({
      kind: 'video',
      url: nativeVideo.mediaUrl,
      thumbUrl: nativeVideo.thumbUrl,
      dim: 0.25,
      title: nativeVideo.title,
      origin: 'native',
      assetId: nativeVideo.id,
      optimized: true,
    });

    expect(
      resolveActiveBackdrop({
        isStudySurface: true,
        focusSceneId: nativeVideo.id,
        focusOverlayDim: 0.12,
        globalWallpaper: DEFAULT_WALLPAPER_SETTINGS,
        nativeWallpapers: [nativeVideo],
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }),
    ).toEqual({ kind: 'none' });

    expect(
      describeGlobalWallpaper(
        { ...DEFAULT_WALLPAPER_SETTINGS, source: 'local', selectedId: nativeVideo.id },
        [],
        [],
        [nativeVideo],
      ),
    ).toBe('本地 · 原生转码视频');

    // 视频错误码精准诊断与自动修复判定
    expect(describeVideoMediaError(1).shouldAutoRepair).toBe(false);
    expect(describeVideoMediaError(2).label).toBe('MEDIA_ERR_NETWORK');
    expect(describeVideoMediaError(2).shouldAutoRepair).toBe(false);
    expect(describeVideoMediaError(3, 'decoder fail').shouldAutoRepair).toBe(true);
    expect(describeVideoMediaError(3).detail).toContain('error=3');
    expect(describeVideoMediaError(4, 'DEMUXER_ERROR').shouldAutoRepair).toBe(true);
    expect(describeVideoMediaError(4).label).toBe('MEDIA_ERR_SRC_NOT_SUPPORTED');
    expect(describeVideoMediaError(undefined).shouldAutoRepair).toBe(false);

    const overrideRes = resolveActiveBackdrop({
      isStudySurface: true,
      focusSceneId: 'study-sakura',
      focusOverlayDim: 0.18,
      globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'system-live', selectedId: 'system-live', backdropDim: 0.4 },
      mediaBlobs: [],
      mediaUrlMap: new Map(),
      folderWallpapers: [],
      nativePassthroughSupported: true,
    });
    expect(overrideRes).toEqual({ kind: 'system-live', dim: 0.4, previewFallback: false });

    expect(
      resolveActiveBackdrop({
        isStudySurface: true,
        focusSceneId: 'study-snow',
        focusOverlayDim: 0.16,
        globalWallpaper: DEFAULT_WALLPAPER_SETTINGS,
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }),
    ).toEqual({ kind: 'none' });

    expect(
      resolveActiveBackdrop({
        isStudySurface: false,
        focusSceneId: FOLLOW_GLOBAL_SCENE_ID,
        focusOverlayDim: 0.16,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'local', selectedId: 'missing-id' },
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }),
    ).toEqual({ kind: 'none' });

    expect(resolveParticlePreset(FOLLOW_GLOBAL_SCENE_ID, 'auto')).toBe('none');
    expect(resolveParticlePreset(FOLLOW_GLOBAL_SCENE_ID, 'rain')).toBe('rain');
    expect(BUILTIN_THEME_WALLPAPERS).toHaveLength(6);
    expect(describeGlobalWallpaper(DEFAULT_WALLPAPER_SETTINGS, [], [])).toContain('纯色');
  });

  it('recovers safely from crashed transcode ids without touching unrelated settings', () => {
    const base = {
      ...createDefaultSettings(),
      dailyGoalMin: 120,
      wallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'folder' as const, selectedId: 'crash-vid-1' },
      focusScreen: { ...createDefaultSettings().focusScreen, sceneId: 'crash-vid-1' },
    };
    const r1 = applyTranscodeCrashRecovery(base, 'crash-vid-1');
    expect(r1.changed).toBe(true);
    expect(r1.nextSettings.wallpaper.source).toBe('none');
    expect(r1.nextSettings.wallpaper.selectedId).toBe('');
    expect(r1.nextSettings.focusScreen.sceneId).toBe(FOLLOW_GLOBAL_SCENE_ID);
    expect(r1.nextSettings.dailyGoalMin).toBe(120);

    const localBase = {
      ...createDefaultSettings(),
      wallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'local' as const, selectedId: 'nw_deadbeef0000' },
    };
    const r2 = applyTranscodeCrashRecovery(localBase, 'nw_deadbeef0000');
    expect(r2.changed).toBe(true);
    expect(r2.nextSettings.wallpaper.source).toBe('none');

    const r3 = applyTranscodeCrashRecovery(base, 'unrelated-id');
    expect(r3.changed).toBe(false);
    expect(r3.nextSettings).toBe(base);
  });
});
