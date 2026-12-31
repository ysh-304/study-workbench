import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bytesToHexPreview,
  classifyRangeSelfTestResponse,
  formatFrontendProbeSection,
  identifyMagicBytes,
  recordLastVideoProbe,
  resetMediaProbeStateForTests,
  runWebViewRangeSelfTest,
} from './mediaProbe';

describe('mediaProbe helpers', () => {
  beforeEach(() => {
    resetMediaProbeStateForTests();
  });
  it('identifies MP4, WebM, Ogg, text, and empty headers accurately', () => {
    const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86]);
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00]);
    const html = new Uint8Array([0x3c, 0x21, 0x44, 0x4f]);
    expect(identifyMagicBytes(mp4)).toBe('MP4 (ftyp)');
    expect(identifyMagicBytes(webm)).toBe('WebM/MKV (EBML)');
    expect(identifyMagicBytes(ogg)).toBe('Ogg/OGV');
    expect(identifyMagicBytes(html)).toBe('疑似 HTML/JSON 文本');
    expect(identifyMagicBytes(new Uint8Array([]))).toBe('空响应');
    expect(bytesToHexPreview(mp4, 4)).toBe('00 00 00 20');
  });

  it('formats frontend codec and range probe diagnostics section', () => {
    recordLastVideoProbe({
      title: '测试视频',
      mediaErrorCode: 4,
      mediaErrorLabel: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
      codecs: {
        userAgent: 'TestUA',
        h264Baseline: 'no',
        h264Main: 'no',
        h264High: 'no',
        webmVp8: 'probably',
        webmVp9: 'probably',
        supportsH264: false,
        supportsWebm: true,
        recommendedFormat: 'webm',
      },
      stream: {
        url: 'https://localhost/__swb_media__/media/abc?token=t',
        ok: true,
        status: 206,
        contentType: 'video/mp4',
        contentRange: 'bytes 0-63/1024',
        contentLength: '64',
        bytesReceived: 64,
        headHex: '00 00 00 20 66 74 79 70',
        magicLabel: 'MP4 (ftyp)',
        error: '',
        probedAt: Date.now(),
      },
    });
    const text = formatFrontendProbeSection();
    expect(text).toContain('[6] WebView 前端媒体探针');
    expect(text).toContain('HTTP=206');
    expect(text).toContain('MP4 (ftyp)');
    expect(text).toContain('MEDIA_ERR_SRC_NOT_SUPPORTED');
  });

  it('classifies Range selftest verdicts for Chromium auto-skip and pre-seek kernels', async () => {
    expect(classifyRangeSelfTestResponse(206, '4567')).toEqual({
      verdict: 'auto-skip',
      needsPreSeek: false,
    });
    expect(classifyRangeSelfTestResponse(206, '0123')).toEqual({
      verdict: 'no-auto-skip',
      needsPreSeek: true,
    });
    expect(classifyRangeSelfTestResponse(200, '01234567')).toEqual({
      verdict: 'no-auto-skip',
      needsPreSeek: true,
    });
    expect(classifyRangeSelfTestResponse(500, 'error')).toEqual({
      verdict: 'inconclusive',
      needsPreSeek: false,
    });

    const autoSkipFetch = vi.fn(async () => new Response('4567', { status: 206 })) as unknown as typeof fetch;
    const r1 = await runWebViewRangeSelfTest(
      'https://localhost/__swb_media__/selftest?token=t',
      autoSkipFetch,
    );
    expect(r1.verdict).toBe('auto-skip');
    expect(r1.needsPreSeek).toBe(false);
    expect(formatFrontendProbeSection()).toContain('Range 内核自检: auto-skip');

    const noSkipFetch = vi.fn(async () => new Response('0123', { status: 206 })) as unknown as typeof fetch;
    const r2 = await runWebViewRangeSelfTest(
      'https://localhost/__swb_media__/selftest?token=t',
      noSkipFetch,
    );
    expect(r2.verdict).toBe('no-auto-skip');
    expect(r2.needsPreSeek).toBe(true);
    expect(formatFrontendProbeSection()).toContain('切换 pre-seek');

    const failingFetch = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const r3 = await runWebViewRangeSelfTest(
      'https://localhost/__swb_media__/selftest?token=t',
      failingFetch,
    );
    expect(r3.verdict).toBe('error');
    expect(r3.needsPreSeek).toBe(false);
  });
});
