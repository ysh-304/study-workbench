import { parseMpkgFile } from './mpkgParser';
import {
  guessMimeType,
  inferWallpaperMediaKind,
  isGifMedia,
  isMpkgFile,
} from './wallpapers';
import type { MediaBlobKind, MediaBlobRecord } from '../types/models';

const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const MAX_OTHER_BYTES = 20 * 1024 * 1024;

function makeMediaId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export type ImportedMediaResult =
  | { ok: true; record: MediaBlobRecord; fromMpkg: boolean }
  | { ok: false; message: string };

/**
 * Web 预览端本地媒体与 `.mpkg`/`.pkg` 导入纯辅助方法：
 * 校验大小上限、推断 MIME 与来源标签并生成可直接写入 IndexedDB 的记录。
 */
export async function buildImportedMediaRecord(
  file: File,
  kind: MediaBlobKind,
): Promise<ImportedMediaResult> {
  if (kind !== 'audio' && isMpkgFile(file.name)) {
    const parsed = await parseMpkgFile(file, file.name);
    if (!parsed.ok) {
      return { ok: false, message: parsed.message };
    }
    const maxBytes = parsed.mediaKind === 'wallpaper-video' ? MAX_VIDEO_BYTES : MAX_OTHER_BYTES;
    if (parsed.sizeBytes > maxBytes) {
      return {
        ok: false,
        message: `提取的媒体过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`,
      };
    }
    return {
      ok: true,
      fromMpkg: true,
      record: {
        id: `custom:${parsed.mediaKind}:${makeMediaId('media')}`,
        kind: parsed.mediaKind,
        name: parsed.title,
        mimeType: parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
        blob: parsed.blob,
        thumbDataUrl: parsed.thumbDataUrl,
        originTag: parsed.originTag,
        createdAt: Date.now(),
      },
    };
  }

  const resolvedKind: MediaBlobKind =
    kind === 'audio' ? 'audio' : inferWallpaperMediaKind(file.name, file.type);
  const maxBytes = resolvedKind === 'wallpaper-video' ? MAX_VIDEO_BYTES : MAX_OTHER_BYTES;
  if (file.size > maxBytes) {
    return {
      ok: false,
      message: `文件过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`,
    };
  }

  const fallbackMime =
    resolvedKind === 'audio'
      ? 'audio/mpeg'
      : guessMimeType(file.name, resolvedKind === 'wallpaper-video' ? 'video' : 'image');
  const originTag =
    resolvedKind === 'wallpaper-video'
      ? 'local-video'
      : resolvedKind === 'wallpaper-image'
        ? isGifMedia(file.name, file.type)
          ? 'local-gif'
          : 'local-image'
        : undefined;

  return {
    ok: true,
    fromMpkg: false,
    record: {
      id: `custom:${resolvedKind}:${makeMediaId('media')}`,
      kind: resolvedKind,
      name: file.name.replace(/\.[^.]+$/, '') || '自定义素材',
      mimeType: file.type && file.type !== 'application/octet-stream' ? file.type : fallbackMime,
      sizeBytes: file.size,
      blob: file,
      originTag,
      createdAt: Date.now(),
    },
  };
}
