import type { WallpaperOriginTag } from '../types/models';
import { GIF_EXT_RE, IMAGE_EXT_RE, VIDEO_EXT_RE, guessMimeType } from './wallpapers';

const MAX_ENTRIES = 4096;
const MAX_DIR_BYTES = 4 * 1024 * 1024;
const MAX_PROJECT_JSON_BYTES = 64 * 1024;
const MAX_TEX_PROBE_BYTES = 4096;
const MAX_THUMB_DATA_URL_BYTES = 512 * 1024;
const MAX_TEX_CANDIDATES = 8;

const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6',
  'mp41', 'mp42', 'mp71', 'M4V ', 'M4A ', 'avc1',
  'dash', 'qt  ', '3gp4', '3gp5', '3gp6', 'f4v ',
]);

interface PkgEntry {
  path: string;
  baseName: string;
  lowerName: string;
  absOffset: number;
  length: number;
}

export type MpkgParseResult =
  | {
      ok: true;
      title: string;
      mediaKind: 'wallpaper-video' | 'wallpaper-image';
      originTag: Extract<WallpaperOriginTag, 'mpkg-video' | 'mpkg-gif' | 'mpkg-image'>;
      mimeType: string;
      blob: Blob;
      sizeBytes: number;
      thumbDataUrl?: string;
    }
  | { ok: false; reason: 'scene-only' | 'invalid'; title: string; message: string };

const asciiDecoder = new TextDecoder('ascii');
const utf8Decoder = new TextDecoder('utf-8');

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name).trim() || 'MPKG 壁纸';
}

function fileBaseName(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return idx >= 0 ? path.slice(idx + 1) : path;
}

async function readSliceBytes(source: Blob, start: number, length: number): Promise<Uint8Array> {
  if (length <= 0 || start < 0 || start >= source.size) return new Uint8Array(0);
  const end = Math.min(source.size, start + length);
  const buf = await source.slice(start, end).arrayBuffer();
  return new Uint8Array(buf);
}

async function readPkgDirectory(
  source: Blob,
  baseOffset: number,
  totalSize: number,
): Promise<PkgEntry[] | null> {
  if (totalSize < 16 || baseOffset < 0 || baseOffset + totalSize > source.size) return null;
  const head = await readSliceBytes(source, baseOffset, Math.min(64, totalSize));
  if (head.length < 16) return null;

  let entryCountOffset = -1;
  const maybeMagicLen = readU32LE(head, 0);
  if (maybeMagicLen >= 4 && maybeMagicLen <= 32 && head.length >= 4 + maybeMagicLen + 4) {
    const magic = asciiDecoder.decode(head.subarray(4, 4 + maybeMagicLen));
    if (/^(PKG|MPK)[A-Z0-9_]*$/i.test(magic)) {
      entryCountOffset = 4 + maybeMagicLen;
    }
  }
  if (entryCountOffset < 0) {
    const rawMagic = asciiDecoder.decode(head.subarray(0, 8));
    if (/^(PKGV|PKGM|MPKG)/i.test(rawMagic)) {
      entryCountOffset = 8;
    }
  }
  if (entryCountOffset < 0 || entryCountOffset + 4 > head.length) return null;

  const entryCount = readU32LE(head, entryCountOffset);
  if (entryCount === 0 || entryCount > MAX_ENTRIES) return null;

  const dirStart = entryCountOffset + 4;
  let buf = await readSliceBytes(source, baseOffset + dirStart, Math.min(256 * 1024, totalSize - dirStart));
  let cursor = 0;
  const rawEntries: Array<{ path: string; rawOffset: number; length: number }> = [];

  const ensureBytes = async (need: number): Promise<boolean> => {
    if (cursor + need <= buf.length) return true;
    const neededTotal = dirStart + cursor + need;
    if (neededTotal > totalSize || cursor + need > MAX_DIR_BYTES) return false;
    const grow = Math.min(totalSize - dirStart, Math.max(buf.length * 2, cursor + need + 4096));
    if (grow > MAX_DIR_BYTES) return false;
    buf = await readSliceBytes(source, baseOffset + dirStart, grow);
    return cursor + need <= buf.length;
  };

  for (let i = 0; i < entryCount; i++) {
    if (!(await ensureBytes(4))) return null;
    const pathLen = readU32LE(buf, cursor);
    cursor += 4;
    if (pathLen === 0 || pathLen > 1024) return null;
    if (!(await ensureBytes(pathLen + 8))) return null;
    const path = utf8Decoder.decode(buf.subarray(cursor, cursor + pathLen));
    cursor += pathLen;
    const rawOffset = readU32LE(buf, cursor);
    const length = readU32LE(buf, cursor + 4);
    cursor += 8;
    rawEntries.push({ path, rawOffset, length });
  }

  const dataStart = dirStart + cursor;
  let hasZeroOffset = false;
  let allRelFit = true;
  let allAbsFit = true;
  for (const e of rawEntries) {
    if (e.rawOffset === 0) hasZeroOffset = true;
    if (dataStart + e.rawOffset + e.length > totalSize) allRelFit = false;
    if (e.rawOffset < dataStart || e.rawOffset + e.length > totalSize) allAbsFit = false;
  }

  let offsetBase: number;
  if (hasZeroOffset && allRelFit) {
    offsetBase = baseOffset + dataStart;
  } else if (allRelFit && !allAbsFit) {
    offsetBase = baseOffset + dataStart;
  } else if (allAbsFit) {
    offsetBase = baseOffset;
  } else {
    return null;
  }

  const entries: PkgEntry[] = [];
  for (const e of rawEntries) {
    const absOffset = offsetBase + e.rawOffset;
    if (absOffset < baseOffset || absOffset + e.length > baseOffset + totalSize) {
      return null;
    }
    const baseName = fileBaseName(e.path);
    entries.push({
      path: e.path,
      baseName,
      lowerName: baseName.toLowerCase(),
      absOffset,
      length: e.length,
    });
  }
  return entries;
}

interface EmbeddedMediaHit {
  offsetDelta: number;
  sliceLength: number;
  mediaKind: 'wallpaper-video' | 'wallpaper-image';
  originTag: Extract<WallpaperOriginTag, 'mpkg-video' | 'mpkg-gif' | 'mpkg-image'>;
  mimeType: string;
}

function refineDeclaredLength(probe: Uint8Array, start: number, entryLen: number): number {
  if (start >= 4) {
    const declared = readU32LE(probe, start - 4);
    if (declared >= 64 && start + declared <= entryLen) {
      return declared;
    }
  }
  return entryLen - start;
}

function sniffTexEmbeddedMedia(probe: Uint8Array, entryLen: number): EmbeddedMediaHit | null {
  if (probe.length < 16) return null;
  const magic = asciiDecoder.decode(probe.subarray(0, 4));
  if (magic !== 'TEXV') return null;

  // 1) MP4 ftyp 盒（常见于 TEXB0004 视频纹理）
  for (let p = 4; p + 8 <= probe.length; p++) {
    if (
      probe[p] === 0x66 && // f
      probe[p + 1] === 0x74 && // t
      probe[p + 2] === 0x79 && // y
      probe[p + 3] === 0x70 // p
    ) {
      const boxSize = readU32BE(probe, p - 4);
      const brand = asciiDecoder.decode(probe.subarray(p + 4, p + 8));
      const printableBrand = /^[\x20-\x7e]{4}$/.test(brand);
      if (boxSize >= 12 && boxSize <= 128 && (MP4_BRANDS.has(brand) || printableBrand)) {
        const start = p - 4;
        const len = refineDeclaredLength(probe, start, entryLen);
        if (len >= 256) {
          return {
            offsetDelta: start,
            sliceLength: len,
            mediaKind: 'wallpaper-video',
            originTag: 'mpkg-video',
            mimeType: 'video/mp4',
          };
        }
      }
    }
  }

  // 2) 内嵌 PNG / JPEG / GIF / WebP（常见于 TEXB0003/0004 图片纹理）
  for (let p = 8; p + 12 <= probe.length; p++) {
    // PNG
    if (
      probe[p] === 0x89 &&
      probe[p + 1] === 0x50 &&
      probe[p + 2] === 0x4e &&
      probe[p + 3] === 0x47 &&
      probe[p + 4] === 0x0d &&
      probe[p + 5] === 0x0a &&
      probe[p + 6] === 0x1a &&
      probe[p + 7] === 0x0a
    ) {
      return {
        offsetDelta: p,
        sliceLength: refineDeclaredLength(probe, p, entryLen),
        mediaKind: 'wallpaper-image',
        originTag: 'mpkg-image',
        mimeType: 'image/png',
      };
    }
    // JPEG
    if (
      probe[p] === 0xff &&
      probe[p + 1] === 0xd8 &&
      probe[p + 2] === 0xff &&
      (probe[p + 3] === 0xe0 ||
        probe[p + 3] === 0xe1 ||
        probe[p + 3] === 0xe2 ||
        probe[p + 3] === 0xdb ||
        probe[p + 3] === 0xee)
    ) {
      return {
        offsetDelta: p,
        sliceLength: refineDeclaredLength(probe, p, entryLen),
        mediaKind: 'wallpaper-image',
        originTag: 'mpkg-image',
        mimeType: 'image/jpeg',
      };
    }
    // GIF
    if (
      probe[p] === 0x47 && // G
      probe[p + 1] === 0x49 && // I
      probe[p + 2] === 0x46 && // F
      probe[p + 3] === 0x38 && // 8
      (probe[p + 4] === 0x37 || probe[p + 4] === 0x39) && // 7 / 9
      probe[p + 5] === 0x61 // a
    ) {
      return {
        offsetDelta: p,
        sliceLength: refineDeclaredLength(probe, p, entryLen),
        mediaKind: 'wallpaper-image',
        originTag: 'mpkg-gif',
        mimeType: 'image/gif',
      };
    }
    // WebP
    if (
      probe[p] === 0x52 && // R
      probe[p + 1] === 0x49 && // I
      probe[p + 2] === 0x46 && // F
      probe[p + 3] === 0x46 && // F
      probe[p + 8] === 0x57 && // W
      probe[p + 9] === 0x45 && // E
      probe[p + 10] === 0x42 && // B
      probe[p + 11] === 0x50 // P
    ) {
      return {
        offsetDelta: p,
        sliceLength: refineDeclaredLength(probe, p, entryLen),
        mediaKind: 'wallpaper-image',
        originTag: 'mpkg-image',
        mimeType: 'image/webp',
      };
    }
  }
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function findEntryByName(entries: PkgEntry[], target: string): PkgEntry | undefined {
  if (!target.trim()) return undefined;
  const clean = fileBaseName(target.trim()).toLowerCase();
  return entries.find((e) => e.lowerName === clean);
}

function isPreviewName(lowerName: string): boolean {
  return lowerName.startsWith('preview.');
}

export async function parseMpkgFile(file: File | Blob, fileName = 'wallpaper.mpkg'): Promise<MpkgParseResult> {
  const fallbackTitle = stripExt(file instanceof File ? file.name : fileName);
  const outerEntries = await readPkgDirectory(file, 0, file.size);
  if (!outerEntries) {
    return {
      ok: false,
      reason: 'invalid',
      title: fallbackTitle,
      message: `无法解析「${fallbackTitle}」：不是有效的 Wallpaper Engine .mpkg/.pkg 容器或索引已损坏`,
    };
  }

  // 读取外层 project.json（限流 64 KB）
  let title = fallbackTitle;
  let targetFile = '';
  let previewFile = '';
  const projectEntry = outerEntries.find((e) => e.lowerName === 'project.json');
  if (projectEntry && projectEntry.length > 0 && projectEntry.length <= MAX_PROJECT_JSON_BYTES) {
    try {
      const jsonBytes = await readSliceBytes(file, projectEntry.absOffset, projectEntry.length);
      const meta = JSON.parse(utf8Decoder.decode(jsonBytes)) as {
        title?: unknown;
        file?: unknown;
        preview?: unknown;
      };
      if (typeof meta.title === 'string' && meta.title.trim()) title = meta.title.trim();
      if (typeof meta.file === 'string') targetFile = meta.file.trim();
      if (typeof meta.preview === 'string') previewFile = meta.preview.trim();
    } catch {
      // 忽略损坏的 project.json，继续尝试读取媒体条目
    }
  }

  // 最多 1 层嵌套 scene.pkg 索引
  const allEntries: PkgEntry[] = [...outerEntries];
  const nestedPkg = outerEntries.find(
    (e) => e.lowerName === 'scene.pkg' || (e.lowerName.endsWith('.pkg') && e.length > 32),
  );
  if (nestedPkg) {
    const inner = await readPkgDirectory(file, nestedPkg.absOffset, nestedPkg.length);
    if (inner) allEntries.push(...inner);
  }

  // 封面缩略图（<= 512 KB 转 dataURL 供小方框即时预览）
  let previewEntry = findEntryByName(outerEntries, previewFile);
  if (!previewEntry || !IMAGE_EXT_RE.test(previewEntry.lowerName)) {
    for (const candidate of ['preview.jpg', 'preview.jpeg', 'preview.png', 'preview.webp', 'preview.gif']) {
      const hit = outerEntries.find((e) => e.lowerName === candidate);
      if (hit) {
        previewEntry = hit;
        break;
      }
    }
  }

  const buildThumbDataUrl = async (): Promise<string | undefined> => {
    if (!previewEntry || previewEntry.length <= 0 || previewEntry.length > MAX_THUMB_DATA_URL_BYTES) {
      return undefined;
    }
    const bytes = await readSliceBytes(file, previewEntry.absOffset, previewEntry.length);
    if (bytes.length === 0) return undefined;
    const mime = guessMimeType(previewEntry.baseName, 'image');
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  };

  // P1: 直接视频条目
  let directVideo = findEntryByName(allEntries, targetFile);
  if (!directVideo || !VIDEO_EXT_RE.test(directVideo.lowerName)) {
    directVideo = allEntries
      .filter((e) => VIDEO_EXT_RE.test(e.lowerName) && e.length > 0)
      .sort((a, b) => b.length - a.length)[0];
  }
  if (directVideo) {
    const mime = guessMimeType(directVideo.baseName, 'video');
    const blob = file.slice(directVideo.absOffset, directVideo.absOffset + directVideo.length, mime);
    return {
      ok: true,
      title,
      mediaKind: 'wallpaper-video',
      originTag: 'mpkg-video',
      mimeType: mime,
      blob,
      sizeBytes: blob.size,
      thumbDataUrl: await buildThumbDataUrl(),
    };
  }

  // P2: .tex 内嵌 MP4 视频纹理
  const texCandidates = allEntries
    .filter((e) => e.lowerName.endsWith('.tex') && e.length >= 64)
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_TEX_CANDIDATES);

  let firstTexImage: { entry: PkgEntry; hit: EmbeddedMediaHit } | null = null;
  for (const tex of texCandidates) {
    const probe = await readSliceBytes(file, tex.absOffset, Math.min(MAX_TEX_PROBE_BYTES, tex.length));
    const hit = sniffTexEmbeddedMedia(probe, tex.length);
    if (!hit) continue;
    if (hit.mediaKind === 'wallpaper-video') {
      const start = tex.absOffset + hit.offsetDelta;
      const blob = file.slice(start, start + hit.sliceLength, hit.mimeType);
      return {
        ok: true,
        title,
        mediaKind: 'wallpaper-video',
        originTag: 'mpkg-video',
        mimeType: hit.mimeType,
        blob,
        sizeBytes: blob.size,
        thumbDataUrl: await buildThumbDataUrl(),
      };
    }
    if (!firstTexImage) firstTexImage = { entry: tex, hit };
  }

  // P3a: 直接非封面 GIF 动图 / 图片
  const directNonPreviewImages = allEntries
    .filter((e) => IMAGE_EXT_RE.test(e.lowerName) && !isPreviewName(e.lowerName) && e.length > 0)
    .sort((a, b) => {
      const aGif = GIF_EXT_RE.test(a.lowerName) ? 1 : 0;
      const bGif = GIF_EXT_RE.test(b.lowerName) ? 1 : 0;
      if (aGif !== bGif) return bGif - aGif;
      return b.length - a.length;
    });
  if (directNonPreviewImages.length > 0) {
    const img = directNonPreviewImages[0];
    const isGif = GIF_EXT_RE.test(img.lowerName);
    const mime = guessMimeType(img.baseName, 'image');
    const blob = file.slice(img.absOffset, img.absOffset + img.length, mime);
    return {
      ok: true,
      title,
      mediaKind: 'wallpaper-image',
      originTag: isGif ? 'mpkg-gif' : 'mpkg-image',
      mimeType: mime,
      blob,
      sizeBytes: blob.size,
      thumbDataUrl: await buildThumbDataUrl(),
    };
  }

  // P3b: .tex 内嵌图片/GIF
  if (firstTexImage) {
    const { entry, hit } = firstTexImage;
    const start = entry.absOffset + hit.offsetDelta;
    const blob = file.slice(start, start + hit.sliceLength, hit.mimeType);
    return {
      ok: true,
      title,
      mediaKind: 'wallpaper-image',
      originTag: hit.originTag,
      mimeType: hit.mimeType,
      blob,
      sizeBytes: blob.size,
      thumbDataUrl: await buildThumbDataUrl(),
    };
  }

  // P4: preview.gif 动态预览图兜底
  const previewGif = outerEntries.find((e) => e.lowerName === 'preview.gif' && e.length > 0);
  if (previewGif) {
    const blob = file.slice(previewGif.absOffset, previewGif.absOffset + previewGif.length, 'image/gif');
    return {
      ok: true,
      title,
      mediaKind: 'wallpaper-image',
      originTag: 'mpkg-gif',
      mimeType: 'image/gif',
      blob,
      sizeBytes: blob.size,
      thumbDataUrl: await buildThumbDataUrl(),
    };
  }

  return {
    ok: false,
    reason: 'scene-only',
    title,
    message: `「${title}」是纯 3D 着色器场景包（无内嵌视频或图片），请使用「系统动态壁纸透传（Wallpaper Engine）」运行`,
  };
}
