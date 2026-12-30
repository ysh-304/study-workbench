import { describe, expect, it } from 'vitest';
import type { FolderWallpaperItem, MediaBlobRecord } from '../types/models';
import {
  BUILTIN_THEME_WALLPAPERS,
  DEFAULT_WALLPAPER_SETTINGS,
  FOLLOW_GLOBAL_SCENE_ID,
  describeGlobalWallpaper,
  filterWallpaperItems,
  inferWallpaperMediaKind,
  makeFavoriteKey,
  normalizeWallpaperSettings,
  resolveActiveBackdrop,
  toggleFavoriteKey,
} from './wallpapers';
import { resolveParticlePreset } from './scenes';

describe('wallpaper core helpers', () => {
  it('normalizes out-of-range settings, invalid sources, and duplicate favorites', () => {
    const normalized = normalizeWallpaperSettings({
      source: 'invalid-source' as never,
      selectedId: 'wp-deep-glint',
      backdropDim: 5,
      glassBlurPx: -10,
      glassOpacity: 0.05,
      reduceBlur: true,
      favorites: ['builtin:wp-deep-glint', '  ', 'builtin:wp-deep-glint', 'local:1'],
    });
    expect(normalized.source).toBe('none');
    expect(normalized.backdropDim).toBe(0.75);
    expect(normalized.glassBlurPx).toBe(0);
    expect(normalized.glassOpacity).toBe(0.28);
    expect(normalized.reduceBlur).toBe(true);
    expect(normalized.favorites).toEqual(['builtin:wp-deep-glint', 'local:1']);
  });

  it('infers dynamic video and image kinds reliably when MIME is empty', () => {
    expect(inferWallpaperMediaKind('your-name.MP4', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('loop.webm', 'application/octet-stream')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('clip.mov', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('scene.mkv', '')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('anim.gif', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('hero.webp', '')).toBe('wallpaper-image');
    expect(inferWallpaperMediaKind('photo', 'video/mp4')).toBe('wallpaper-video');
    expect(inferWallpaperMediaKind('photo.png', 'image/png')).toBe('wallpaper-image');
  });

  it('toggles favorites and filters catalog by tab, query, and star status', () => {
    const fav1 = makeFavoriteKey('builtin', 'wp-deep-glint');
    const added = toggleFavoriteKey([], fav1);
    expect(added).toEqual([fav1]);
    expect(toggleFavoriteKey(added, fav1)).toEqual([]);

    const items = [
      { title: '深海微光', favKey: 'builtin:wp-deep-glint', category: 'builtin' as const },
      { title: '你的名字', favKey: 'folder:abc', category: 'folder' as const },
      { title: '本地雨夜', favKey: 'local:xyz', category: 'local' as const },
    ];
    expect(filterWallpaperItems(items, 'all', '', [])).toHaveLength(3);
    expect(filterWallpaperItems(items, 'folder', '名字', [])).toHaveLength(1);
    expect(filterWallpaperItems(items, 'favorites', '', ['folder:abc'])).toEqual([items[1]]);
    expect(filterWallpaperItems(items, 'system', '', ['folder:abc'])).toEqual([]);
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
      originTag: 'steam-video',
      mediaUrl: 'http://127.0.0.1:12345/media/0123456789abcdef0123?token=tok',
      thumbUrl: null,
      sizeBytes: 2048,
    };
    const urlMap = new Map([[localVideo.id, 'blob:local-video']]);

    // 1. 普通页面默认纯色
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

    // 2. 全局内置流光壁纸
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
    if (builtinRes.kind === 'builtin-theme') {
      expect(builtinRes.wallpaper.id).toBe('wp-twilight-glow');
    }

    // 3. 全局文件夹 Steam 视频，自习室选择跟随全局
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
      dim: 0.35,
      title: '你的名字',
      origin: 'folder',
    });

    // 4. 自习室独立覆盖为京都樱庭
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
    expect(overrideRes.kind).toBe('study-scene');
    if (overrideRes.kind === 'study-scene') {
      expect(overrideRes.scene.id).toBe('study-sakura');
      expect(overrideRes.dim).toBe(0.18);
    }

    // 5. 系统动态壁纸透传（原生 vs Web 模拟底）
    expect(
      resolveActiveBackdrop({
        isStudySurface: false,
        focusSceneId: 'study-snow',
        focusOverlayDim: 0.16,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'system-live', selectedId: 'system-live', backdropDim: 0.32 },
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }),
    ).toEqual({ kind: 'system-live', dim: 0.32, previewFallback: false });

    expect(
      resolveActiveBackdrop({
        isStudySurface: false,
        focusSceneId: 'study-snow',
        focusOverlayDim: 0.16,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'system-live', selectedId: 'system-live', backdropDim: 0.32 },
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: false,
      }),
    ).toEqual({ kind: 'system-live', dim: 0.32, previewFallback: true });

    // 6. 本地视频被删除后普通页面回退 none、自习室跟随全局回退 study-snow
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

    expect(
      resolveActiveBackdrop({
        isStudySurface: true,
        focusSceneId: FOLLOW_GLOBAL_SCENE_ID,
        focusOverlayDim: 0.16,
        globalWallpaper: { ...DEFAULT_WALLPAPER_SETTINGS, source: 'local', selectedId: 'missing-id' },
        mediaBlobs: [],
        mediaUrlMap: new Map(),
        folderWallpapers: [],
        nativePassthroughSupported: true,
      }).kind,
    ).toBe('study-scene');

    // 7. 颗粒默认对 follow-global 关闭
    expect(resolveParticlePreset(FOLLOW_GLOBAL_SCENE_ID, 'auto')).toBe('none');
    expect(resolveParticlePreset(FOLLOW_GLOBAL_SCENE_ID, 'rain')).toBe('rain');
    expect(BUILTIN_THEME_WALLPAPERS).toHaveLength(6);
    expect(describeGlobalWallpaper(DEFAULT_WALLPAPER_SETTINGS, [], [])).toContain('纯色');
  });
});
