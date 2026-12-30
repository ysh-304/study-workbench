import { describe, expect, it } from 'vitest';
import { parseMpkgFile } from './mpkgParser';

const enc = new TextEncoder();

function u32le(n: number): Uint8Array {
  const buf = new Uint8Array(4);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, n >>> 0, true);
  return buf;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function buildPkg(
  entries: Array<{ path: string; data: Uint8Array }>,
  options?: { magic?: string; absoluteOffsets?: boolean; bareMagic?: boolean },
): Uint8Array<ArrayBuffer> {
  const magicBytes = enc.encode(options?.magic ?? 'PKGV0019');
  const headerChunks: Uint8Array[] = [];
  if (options?.bareMagic) {
    headerChunks.push(magicBytes);
  } else {
    headerChunks.push(u32le(magicBytes.length), magicBytes);
  }
  headerChunks.push(u32le(entries.length));

  let dirSize = headerChunks.reduce((s, c) => s + c.length, 0);
  for (const e of entries) {
    dirSize += 4 + enc.encode(e.path).length + 8;
  }

  let relOffset = 0;
  for (const e of entries) {
    const pathBytes = enc.encode(e.path);
    const storedOffset = options?.absoluteOffsets ? dirSize + relOffset : relOffset;
    headerChunks.push(u32le(pathBytes.length), pathBytes, u32le(storedOffset), u32le(e.data.length));
    relOffset += e.data.length;
  }

  return concatBytes([...headerChunks, ...entries.map((e) => e.data)]);
}

function makeFakeMp4(size = 512): Uint8Array {
  const out = new Uint8Array(size);
  // [boxSize=0x18 BE] "ftyp" "isom"
  out[3] = 0x18;
  out.set(enc.encode('ftypisom'), 4);
  return out;
}

function makeFakePng(): Uint8Array {
  const hdr = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const body = new Uint8Array(80);
  return concatBytes([hdr, body]);
}

function makeFakeGif(): Uint8Array {
  const hdr = enc.encode('GIF89a');
  const body = new Uint8Array(40);
  return concatBytes([hdr, body]);
}

describe('mpkgParser', () => {
  it('parses a standard video .mpkg with project.json title and preview.jpg thumbnail', async () => {
    const projectJson = enc.encode(
      JSON.stringify({ title: '星空少女', type: 'video', file: 'loop.mp4', preview: 'preview.jpg' }),
    );
    const previewJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
    const videoData = makeFakeMp4(1024);

    const bytes = buildPkg([
      { path: 'project.json', data: projectJson },
      { path: 'preview.jpg', data: previewJpg },
      { path: 'loop.mp4', data: videoData },
    ]);
    const res = await parseMpkgFile(new Blob([bytes]), 'test.mpkg');

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.title).toBe('星空少女');
      expect(res.mediaKind).toBe('wallpaper-video');
      expect(res.originTag).toBe('mpkg-video');
      expect(res.mimeType).toBe('video/mp4');
      expect(res.sizeBytes).toBe(1024);
      expect(res.thumbDataUrl?.startsWith('data:image/jpeg;base64,')).toBe(true);
      const sliced = new Uint8Array(await res.blob.arrayBuffer());
      expect(sliced.slice(4, 8)).toEqual(enc.encode('ftyp'));
    }
  });

  it('recursively inspects nested scene.pkg to extract video entries', async () => {
    const innerPkg = buildPkg([
      { path: 'materials/bg.mp4', data: makeFakeMp4(640) },
    ]);
    const outerPkg = buildPkg(
      [
        { path: 'project.json', data: enc.encode(JSON.stringify({ title: '嵌套场景', type: 'scene' })) },
        { path: 'scene.pkg', data: innerPkg },
      ],
      { absoluteOffsets: true },
    );
    const res = await parseMpkgFile(new Blob([outerPkg]), 'nested.mpkg');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.title).toBe('嵌套场景');
      expect(res.originTag).toBe('mpkg-video');
      expect(res.sizeBytes).toBe(640);
    }
  });

  it('carves embedded MP4 stream from TEXB0004 .tex entry', async () => {
    const mp4 = makeFakeMp4(512);
    const texHeader = concatBytes([
      enc.encode('TEXV0005\0TEXI0001\0TEXB0004\0'),
      new Uint8Array(12),
      u32le(mp4.length),
    ]);
    const tex = concatBytes([texHeader, mp4]);
    const pkg = buildPkg(
      [
        { path: 'materials/video.tex', data: tex },
      ],
      { bareMagic: true },
    );
    const res = await parseMpkgFile(new Blob([pkg]), 'tex-video.mpkg');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mediaKind).toBe('wallpaper-video');
      expect(res.originTag).toBe('mpkg-video');
      expect(res.sizeBytes).toBe(512);
    }
  });

  it('extracts embedded PNG from .tex and falls back to preview.gif when no video/image exists', async () => {
    const png = makeFakePng();
    const texPng = concatBytes([enc.encode('TEXV0005\0TEXI0001\0TEXB0003\0'), new Uint8Array(8), png]);
    const pkgPng = buildPkg([{ path: 'materials/bg.tex', data: texPng }]);
    const resPng = await parseMpkgFile(new Blob([pkgPng]), 'tex-png.mpkg');
    expect(resPng.ok).toBe(true);
    if (resPng.ok) {
      expect(resPng.mediaKind).toBe('wallpaper-image');
      expect(resPng.originTag).toBe('mpkg-image');
      expect(resPng.mimeType).toBe('image/png');
    }

    const pkgGif = buildPkg([{ path: 'preview.gif', data: makeFakeGif() }]);
    const resGif = await parseMpkgFile(new Blob([pkgGif]), 'anim.mpkg');
    expect(resGif.ok).toBe(true);
    if (resGif.ok) {
      expect(resGif.originTag).toBe('mpkg-gif');
      expect(resGif.mimeType).toBe('image/gif');
    }
  });

  it('reports scene-only when archive contains no playable video or image', async () => {
    const pkg = buildPkg([
      { path: 'project.json', data: enc.encode(JSON.stringify({ title: '纯3D着色器', type: 'scene' })) },
      { path: 'shaders/main.frag', data: enc.encode('void main() {}') },
    ]);
    const res = await parseMpkgFile(new Blob([pkg]), 'shader.mpkg');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('scene-only');
      expect(res.title).toBe('纯3D着色器');
    }
  });

  it('safely rejects invalid headers and out-of-bounds entry offsets', async () => {
    const garbage = new Blob([enc.encode('NOT_A_VALID_MPKG_FILE_HEADER')]);
    const resBad = await parseMpkgFile(garbage, 'bad.mpkg');
    expect(resBad.ok).toBe(false);
    if (!resBad.ok) expect(resBad.reason).toBe('invalid');

    const badOffset = concatBytes([
      u32le(8),
      enc.encode('PKGV0019'),
      u32le(1),
      u32le(8),
      enc.encode('loop.mp4'),
      u32le(999999),
      u32le(500000),
    ]);
    const resOob = await parseMpkgFile(new Blob([badOffset]), 'oob.mpkg');
    expect(resOob.ok).toBe(false);
    if (!resOob.ok) expect(resOob.reason).toBe('invalid');
  });
});
