import type {
  AppSettings,
  FolderWallpaperItem,
  GlobalWallpaperSettings,
  GlobalWallpaperSource,
  MediaBlobRecord,
  NativeWallpaperItem,
  WallpaperCatalogTab,
} from '../types/models';
import { FOLLOW_GLOBAL_SCENE_ID, getSceneById, type StudySceneDescriptor } from './scenes';

export { FOLLOW_GLOBAL_SCENE_ID };

export interface BuiltinThemeWallpaper {
  id: string;
  name: string;
  tag: string;
  tone: 'dark' | 'light';
  backgroundCss: string;
  auraCss: string;
  previewCss: string;
}

export const DEFAULT_WALLPAPER_SETTINGS: GlobalWallpaperSettings = {
  source: 'none',
  selectedId: '',
  backdropDim: 0.28,
  glassBlurPx: 18,
  glassOpacity: 0.56,
  reduceBlur: false,
};

export const BUILTIN_THEME_WALLPAPERS: BuiltinThemeWallpaper[] = [
  {
    id: 'wp-deep-glint',
    name: '深海微光',
    tag: '流光',
    tone: 'dark',
    backgroundCss:
      'radial-gradient(ellipse at 18% 22%, rgba(56,189,248,0.42), transparent 52%), radial-gradient(ellipse at 82% 76%, rgba(99,102,241,0.38), transparent 54%), linear-gradient(150deg, #040c1f 0%, #0b2454 48%, #103b7a 100%)',
    auraCss:
      'radial-gradient(circle at 30% 65%, rgba(56,189,248,0.28), transparent 46%), radial-gradient(circle at 75% 24%, rgba(165,180,252,0.26), transparent 42%)',
    previewCss:
      'radial-gradient(circle at 24% 24%, rgba(96,165,250,0.68), transparent 55%), linear-gradient(145deg, #06132f 0%, #103470 56%, #1e40af 100%)',
  },
  {
    id: 'wp-sunlit-blinds',
    name: '晴日百叶',
    tag: '晨光',
    tone: 'light',
    backgroundCss:
      'repeating-linear-gradient(168deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 26px, rgba(148,163,184,0.1) 26px, rgba(148,163,184,0.1) 46px), radial-gradient(ellipse at 78% 18%, rgba(254,240,138,0.52), transparent 50%), linear-gradient(145deg, #e7e5e4 0%, #f5f5f4 45%, #dbeafe 100%)',
    auraCss:
      'radial-gradient(circle at 70% 25%, rgba(253,230,138,0.36), transparent 48%), radial-gradient(circle at 22% 72%, rgba(186,230,253,0.34), transparent 52%)',
    previewCss:
      'repeating-linear-gradient(166deg, rgba(255,255,255,0.45) 0 12px, rgba(148,163,184,0.18) 12px 22px), linear-gradient(140deg, #ede9e3 0%, #f7f4ee 48%, #d8e6f5 100%)',
  },
  {
    id: 'wp-mist-mica',
    name: '柔雾云母',
    tag: '云母',
    tone: 'dark',
    backgroundCss:
      'radial-gradient(ellipse at 26% 18%, rgba(148,163,184,0.36), transparent 54%), radial-gradient(ellipse at 76% 80%, rgba(129,140,248,0.34), transparent 50%), linear-gradient(155deg, #111827 0%, #1e293b 48%, #312e81 100%)',
    auraCss:
      'radial-gradient(circle at 60% 35%, rgba(196,181,253,0.22), transparent 44%), radial-gradient(circle at 24% 78%, rgba(147,197,253,0.22), transparent 46%)',
    previewCss:
      'radial-gradient(circle at 70% 72%, rgba(165,180,252,0.42), transparent 52%), linear-gradient(145deg, #172033 0%, #24324c 52%, #3b3f73 100%)',
  },
  {
    id: 'wp-obsidian-facet',
    name: '黑曜棱面',
    tag: '极简',
    tone: 'dark',
    backgroundCss:
      'linear-gradient(128deg, rgba(255,255,255,0.06) 0 36%, transparent 36.2%), linear-gradient(308deg, rgba(59,130,246,0.16) 0 28%, transparent 28.2%), linear-gradient(160deg, #05080f 0%, #0f172a 52%, #182236 100%)',
    auraCss:
      'radial-gradient(circle at 18% 82%, rgba(56,189,248,0.16), transparent 45%), radial-gradient(circle at 84% 18%, rgba(148,163,184,0.18), transparent 42%)',
    previewCss:
      'linear-gradient(132deg, rgba(255,255,255,0.14) 0 40%, transparent 40.5%), linear-gradient(160deg, #070b14 0%, #162033 55%, #24334d 100%)',
  },
  {
    id: 'wp-twilight-glow',
    name: '暮色余晖',
    tag: '晚霞',
    tone: 'dark',
    backgroundCss:
      'radial-gradient(ellipse at 22% 84%, rgba(251,146,60,0.46), transparent 50%), radial-gradient(ellipse at 76% 24%, rgba(192,132,252,0.34), transparent 52%), linear-gradient(155deg, #131c36 0%, #3b325c 52%, #7c4f53 100%)',
    auraCss:
      'radial-gradient(circle at 38% 72%, rgba(253,186,116,0.28), transparent 46%), radial-gradient(circle at 78% 28%, rgba(244,114,182,0.2), transparent 44%)',
    previewCss:
      'radial-gradient(circle at 26% 78%, rgba(251,146,60,0.6), transparent 50%), linear-gradient(150deg, #182342 0%, #443966 55%, #8a5a56 100%)',
  },
  {
    id: 'wp-starlit-study',
    name: '星夜静境',
    tag: '夜空',
    tone: 'dark',
    backgroundCss:
      'radial-gradient(ellipse at 50% 14%, rgba(96,165,250,0.34), transparent 50%), radial-gradient(ellipse at 84% 78%, rgba(251,191,36,0.22), transparent 44%), linear-gradient(168deg, #070d20 0%, #12214a 52%, #1d2d5f 100%)',
    auraCss:
      'radial-gradient(circle at 20% 24%, rgba(224,242,254,0.22), transparent 42%), radial-gradient(circle at 74% 72%, rgba(253,224,71,0.18), transparent 44%)',
    previewCss:
      'radial-gradient(circle at 52% 20%, rgba(125,211,252,0.5), transparent 50%), radial-gradient(circle at 80% 82%, rgba(251,191,36,0.38), transparent 45%), linear-gradient(160deg, #080e24 0%, #152654 60%, #243873 100%)',
  },
];

const VALID_SOURCES = new Set<GlobalWallpaperSource>([
  'none',
  'builtin',
  'local',
  'folder',
  'system-live',
]);

export const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|mkv|3gp|ogv|ts|avi)$/i;
export const GIF_EXT_RE = /\.gif$/i;
export const IMAGE_EXT_RE = /\.(gif|webp|png|apng|jpg|jpeg|jfif|bmp|avif|heic|heif)$/i;
export const MPKG_EXT_RE = /\.(mpkg|pkg)$/i;

export const WALLPAPER_FILE_ACCEPT =
  'image/*,video/*,.mp4,.m4v,.webm,.mov,.mkv,.3gp,.ogv,.gif,.webp,.apng,.png,.jpg,.jpeg,.jfif,.bmp,.avif,.heic,.heif,.mpkg,.pkg';

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeWallpaperSettings(
  raw?: Partial<GlobalWallpaperSettings> | null,
): GlobalWallpaperSettings {
  const source: GlobalWallpaperSource =
    raw?.source && VALID_SOURCES.has(raw.source) ? raw.source : DEFAULT_WALLPAPER_SETTINGS.source;
  const selectedId = typeof raw?.selectedId === 'string' ? raw.selectedId : '';
  return {
    source,
    selectedId,
    backdropDim: clamp(raw?.backdropDim, 0, 0.75, DEFAULT_WALLPAPER_SETTINGS.backdropDim),
    glassBlurPx: Math.round(clamp(raw?.glassBlurPx, 0, 28, DEFAULT_WALLPAPER_SETTINGS.glassBlurPx)),
    glassOpacity: clamp(raw?.glassOpacity, 0.28, 0.88, DEFAULT_WALLPAPER_SETTINGS.glassOpacity),
    reduceBlur: Boolean(raw?.reduceBlur),
  };
}

export function isMpkgFile(fileName: string): boolean {
  return MPKG_EXT_RE.test(fileName.trim());
}

export function isGifMedia(fileName: string, mimeType?: string): boolean {
  return (mimeType ?? '').toLowerCase() === 'image/gif' || GIF_EXT_RE.test(fileName.trim());
}

export function inferWallpaperMediaKind(
  fileName: string,
  mimeType?: string,
): 'wallpaper-video' | 'wallpaper-image' {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('video/')) return 'wallpaper-video';
  if (VIDEO_EXT_RE.test(fileName.trim())) return 'wallpaper-video';
  if (IMAGE_EXT_RE.test(fileName.trim())) return 'wallpaper-image';
  return 'wallpaper-image';
}

export function guessMimeType(fileName: string, fallbackKind: 'video' | 'image'): string {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.ogv')) return 'video/ogg';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.ts')) return 'video/mp2t';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.apng') || lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.jfif')) return 'image/jpeg';
  return fallbackKind === 'video' ? 'video/mp4' : 'image/jpeg';
}

export function getBuiltinWallpaperById(id: string): BuiltinThemeWallpaper {
  return BUILTIN_THEME_WALLPAPERS.find((item) => item.id === id) ?? BUILTIN_THEME_WALLPAPERS[0];
}

export function describeGlobalWallpaper(
  wp: GlobalWallpaperSettings,
  mediaBlobs: MediaBlobRecord[],
  folderWallpapers: FolderWallpaperItem[],
  nativeWallpapers: NativeWallpaperItem[] = [],
): string {
  switch (wp.source) {
    case 'none':
      return '纯色画布（未开启壁纸）';
    case 'builtin':
      return `内置 · ${getBuiltinWallpaperById(wp.selectedId).name}`;
    case 'local': {
      const nativeHit = nativeWallpapers.find((m) => m.id === wp.selectedId);
      if (nativeHit) return `本地 · ${nativeHit.title}`;
      const hit = mediaBlobs.find((m) => m.id === wp.selectedId);
      return hit ? `本地 · ${hit.name}` : '本地素材已失效';
    }
    case 'folder': {
      const hit = folderWallpapers.find((item) => item.id === wp.selectedId);
      return hit ? `文件夹 · ${hit.title}` : '文件夹壁纸待扫描';
    }
    case 'system-live':
      return '系统动态壁纸透传';
  }
}

export interface VideoMediaErrorInfo {
  code: number;
  label: string;
  detail: string;
  shouldAutoRepair: boolean;
}

export function describeVideoMediaError(
  code?: number | null,
  rawMessage?: string | null,
): VideoMediaErrorInfo {
  const errCode = typeof code === 'number' ? code : 0;
  const suffix = rawMessage && rawMessage.trim() ? `（${rawMessage.trim()}）` : '';
  switch (errCode) {
    case 1:
      return {
        code: 1,
        label: 'MEDIA_ERR_ABORTED',
        detail: `视频播放被中断${suffix}`,
        shouldAutoRepair: false,
      };
    case 2:
      return {
        code: 2,
        label: 'MEDIA_ERR_NETWORK',
        detail: `本地流媒体读取失败${suffix}`,
        shouldAutoRepair: false,
      };
    case 3:
      return {
        code: 3,
        label: 'MEDIA_ERR_DECODE',
        detail: `当前 WebView 无法解码该视频流（error=3）${suffix}`,
        shouldAutoRepair: true,
      };
    case 4:
      return {
        code: 4,
        label: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
        detail: `视频封装或编码不受当前 WebView 支持（error=4）${suffix}`,
        shouldAutoRepair: true,
      };
    default:
      return {
        code: errCode,
        label: 'MEDIA_ERR_UNKNOWN',
        detail: `视频播放发生未知错误（error=${errCode}）${suffix}`,
        shouldAutoRepair: false,
      };
  }
}

export type ActiveBackdropState =
  | { kind: 'none' }
  | { kind: 'system-live'; dim: number; previewFallback: boolean }
  | { kind: 'builtin-theme'; wallpaper: BuiltinThemeWallpaper; dim: number }
  | { kind: 'study-scene'; scene: StudySceneDescriptor; dim: number }
  | {
      kind: 'video';
      url: string;
      thumbUrl?: string | null;
      dim: number;
      title: string;
      origin: 'native' | 'folder' | 'local-blob';
      assetId: string;
      optimized: boolean;
    }
  | {
      kind: 'image';
      url: string;
      dim: number;
      title: string;
      origin: 'native' | 'folder' | 'local-blob';
      assetId: string;
    };

export interface ResolveActiveBackdropInput {
  isStudySurface: boolean;
  focusSceneId: string;
  focusOverlayDim: number;
  globalWallpaper: GlobalWallpaperSettings;
  nativeWallpapers?: NativeWallpaperItem[];
  mediaBlobs: MediaBlobRecord[];
  mediaUrlMap: Map<string, string>;
  folderWallpapers: FolderWallpaperItem[];
  nativePassthroughSupported: boolean;
}

export function resolveActiveBackdrop(input: ResolveActiveBackdropInput): ActiveBackdropState {
  const {
    isStudySurface,
    focusSceneId,
    focusOverlayDim,
    globalWallpaper,
    nativeWallpapers = [],
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    nativePassthroughSupported,
  } = input;

  if (isStudySurface && focusSceneId !== FOLLOW_GLOBAL_SCENE_ID) {
    if (focusSceneId.startsWith('nw_')) {
      const nativeItem = nativeWallpapers.find((m) => m.id === focusSceneId);
      if (nativeItem && nativeItem.mediaUrl) {
        if (nativeItem.mediaKind === 'video') {
          return {
            kind: 'video',
            url: nativeItem.mediaUrl,
            thumbUrl: nativeItem.thumbUrl ?? null,
            dim: focusOverlayDim,
            title: nativeItem.title,
            origin: 'native',
            assetId: nativeItem.id,
            optimized: nativeItem.optimized,
          };
        }
        return {
          kind: 'image',
          url: nativeItem.mediaUrl,
          dim: focusOverlayDim,
          title: nativeItem.title,
          origin: 'native',
          assetId: nativeItem.id,
        };
      }
    }
    if (focusSceneId.startsWith('custom:')) {
      const blob = mediaBlobs.find((m) => m.id === focusSceneId);
      const url = blob ? mediaUrlMap.get(blob.id) : undefined;
      if (blob && url) {
        if (blob.kind === 'wallpaper-video') {
          return {
            kind: 'video',
            url,
            thumbUrl: blob.thumbDataUrl ?? null,
            dim: focusOverlayDim,
            title: blob.name,
            origin: 'local-blob',
            assetId: blob.id,
            optimized: false,
          };
        }
        return {
          kind: 'image',
          url,
          dim: focusOverlayDim,
          title: blob.name,
          origin: 'local-blob',
          assetId: blob.id,
        };
      }
    }
    return {
      kind: 'study-scene',
      scene: getSceneById(focusSceneId),
      dim: focusOverlayDim,
    };
  }

  const fallbackForStudy = (): ActiveBackdropState =>
    isStudySurface
      ? { kind: 'study-scene', scene: getSceneById('study-snow'), dim: focusOverlayDim }
      : { kind: 'none' };

  switch (globalWallpaper.source) {
    case 'system-live':
      return {
        kind: 'system-live',
        dim: globalWallpaper.backdropDim,
        previewFallback: !nativePassthroughSupported,
      };
    case 'builtin':
      return {
        kind: 'builtin-theme',
        wallpaper: getBuiltinWallpaperById(globalWallpaper.selectedId),
        dim: globalWallpaper.backdropDim,
      };
    case 'local': {
      const nativeItem = nativeWallpapers.find((m) => m.id === globalWallpaper.selectedId);
      if (nativeItem && nativeItem.mediaUrl) {
        if (nativeItem.mediaKind === 'video') {
          return {
            kind: 'video',
            url: nativeItem.mediaUrl,
            thumbUrl: nativeItem.thumbUrl ?? null,
            dim: globalWallpaper.backdropDim,
            title: nativeItem.title,
            origin: 'native',
            assetId: nativeItem.id,
            optimized: nativeItem.optimized,
          };
        }
        return {
          kind: 'image',
          url: nativeItem.mediaUrl,
          dim: globalWallpaper.backdropDim,
          title: nativeItem.title,
          origin: 'native',
          assetId: nativeItem.id,
        };
      }
      const blob = mediaBlobs.find((m) => m.id === globalWallpaper.selectedId);
      const url = blob ? mediaUrlMap.get(blob.id) : undefined;
      if (blob && url) {
        if (blob.kind === 'wallpaper-video') {
          return {
            kind: 'video',
            url,
            thumbUrl: blob.thumbDataUrl ?? null,
            dim: globalWallpaper.backdropDim,
            title: blob.name,
            origin: 'local-blob',
            assetId: blob.id,
            optimized: false,
          };
        }
        return {
          kind: 'image',
          url,
          dim: globalWallpaper.backdropDim,
          title: blob.name,
          origin: 'local-blob',
          assetId: blob.id,
        };
      }
      return fallbackForStudy();
    }
    case 'folder': {
      const entry = folderWallpapers.find((item) => item.id === globalWallpaper.selectedId);
      if (entry && entry.mediaUrl) {
        if (entry.mediaKind === 'video') {
          return {
            kind: 'video',
            url: entry.mediaUrl,
            thumbUrl: entry.thumbUrl ?? null,
            dim: globalWallpaper.backdropDim,
            title: entry.title,
            origin: 'folder',
            assetId: entry.id,
            optimized: Boolean(entry.optimized),
          };
        }
        return {
          kind: 'image',
          url: entry.mediaUrl,
          dim: globalWallpaper.backdropDim,
          title: entry.title,
          origin: 'folder',
          assetId: entry.id,
        };
      }
      return fallbackForStudy();
    }
    case 'none':
    default:
      return fallbackForStudy();
  }
}

export function filterWallpaperItems<
  T extends { title: string; category: 'builtin' | 'local' | 'folder' },
>(items: T[], tab: WallpaperCatalogTab, query: string): T[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (tab === 'builtin' && item.category !== 'builtin') return false;
    if (tab === 'local' && item.category !== 'local') return false;
    if (tab === 'folder' && item.category !== 'folder') return false;
    if (tab === 'system') return false;
    if (q && !item.title.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** 转码崩溃熔断恢复：仅将匹配崩溃 ID 的全局壁纸/自习室场景安全回退，零改动其余学习数据 */
export function applyTranscodeCrashRecovery(
  settings: AppSettings,
  crashedId: string,
): { changed: boolean; nextSettings: AppSettings } {
  if (!crashedId) {
    return { changed: false, nextSettings: settings };
  }
  const wpHit =
    (settings.wallpaper.source === 'folder' || settings.wallpaper.source === 'local') &&
    settings.wallpaper.selectedId === crashedId;
  const sceneHit = settings.focusScreen.sceneId === crashedId;
  if (!wpHit && !sceneHit) {
    return { changed: false, nextSettings: settings };
  }
  return {
    changed: true,
    nextSettings: {
      ...settings,
      wallpaper: wpHit
        ? { ...settings.wallpaper, source: 'none', selectedId: '' }
        : settings.wallpaper,
      focusScreen: sceneHit
        ? { ...settings.focusScreen, sceneId: 'study-snow' }
        : settings.focusScreen,
      updatedAt: Date.now(),
    },
  };
}

export function getOriginBadgeLabel(
  originTag?: string,
  fallbackKind: 'video' | 'image' = 'image',
): string {
  switch (originTag) {
    case 'mpkg-video':
      return 'MPKG 视频';
    case 'mpkg-gif':
      return 'MPKG 动图';
    case 'mpkg-image':
      return 'MPKG 图片';
    case 'steam-video':
      return 'Steam 视频';
    case 'folder-gif':
    case 'local-gif':
      return 'GIF 动图';
    case 'folder-video':
    case 'local-video':
      return '视频';
    case 'folder-image':
    case 'local-image':
      return '图片';
    default:
      return fallbackKind === 'video' ? '视频' : '图片';
  }
}
