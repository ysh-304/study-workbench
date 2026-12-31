export interface CodecSupportReport {
  userAgent: string;
  h264Baseline: string;
  h264Main: string;
  h264High: string;
  webmVp8: string;
  webmVp9: string;
  supportsH264: boolean;
  supportsWebm: boolean;
  recommendedFormat: 'mp4' | 'webm';
}

export interface StreamRangeProbeResult {
  url: string;
  ok: boolean;
  status: number;
  contentType: string;
  contentRange: string;
  contentLength: string;
  bytesReceived: number;
  headHex: string;
  magicLabel: string;
  error: string;
  probedAt: number;
}

export type RangeSelfTestVerdict = 'auto-skip' | 'no-auto-skip' | 'inconclusive' | 'error';

export interface RangeSelfTestResult {
  url: string;
  verdict: RangeSelfTestVerdict;
  needsPreSeek: boolean;
  httpStatus: number;
  rawText: string;
  elapsedMs: number;
  error: string;
  probedAt: number;
}

export interface LastVideoProbeRecord {
  title: string;
  kind?: 'media-error' | 'preprobe-incompatible' | 'stall-timeout';
  mediaErrorCode: number;
  mediaErrorLabel: string;
  preProbeReason?: string;
  preProbeElapsedMs?: number;
  codecs: CodecSupportReport;
  stream: StreamRangeProbeResult | null;
}

let lastVideoProbe: LastVideoProbeRecord | null = null;
let lastRangeSelfTest: RangeSelfTestResult | null = null;

export function classifyRangeSelfTestResponse(
  status: number,
  bodyText: string,
): { verdict: RangeSelfTestVerdict; needsPreSeek: boolean } {
  if (status !== 206 && status !== 200) {
    return { verdict: 'inconclusive', needsPreSeek: false };
  }
  if (bodyText === '4567') {
    return { verdict: 'auto-skip', needsPreSeek: false };
  }
  if (bodyText === '0123' || (bodyText.startsWith('0123') && bodyText.length <= 16)) {
    return { verdict: 'no-auto-skip', needsPreSeek: true };
  }
  return { verdict: 'inconclusive', needsPreSeek: false };
}

export async function runWebViewRangeSelfTest(
  selftestUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RangeSelfTestResult> {
  const nowFn =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? () => performance.now()
      : () => Date.now();
  const t0 = nowFn();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 1500) : null;
  try {
    const resp = await fetchImpl(selftestUrl, {
      method: 'GET',
      headers: { Range: 'bytes=4-7' },
      cache: 'no-store',
      signal: controller?.signal,
    });
    const rawText = await resp.text();
    const elapsedMs = Math.max(0, Math.round(nowFn() - t0));
    const classified = classifyRangeSelfTestResponse(resp.status, rawText);
    const result: RangeSelfTestResult = {
      url: selftestUrl,
      verdict: classified.verdict,
      needsPreSeek: classified.needsPreSeek,
      httpStatus: resp.status,
      rawText: rawText.slice(0, 24),
      elapsedMs,
      error: '',
      probedAt: Date.now(),
    };
    lastRangeSelfTest = result;
    return result;
  } catch (err) {
    const elapsedMs = Math.max(0, Math.round(nowFn() - t0));
    const result: RangeSelfTestResult = {
      url: selftestUrl,
      verdict: 'error',
      needsPreSeek: false,
      httpStatus: 0,
      rawText: '',
      elapsedMs,
      error: err instanceof Error ? err.message : String(err),
      probedAt: Date.now(),
    };
    lastRangeSelfTest = result;
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getLastRangeSelfTest(): RangeSelfTestResult | null {
  return lastRangeSelfTest;
}

export function resetMediaProbeStateForTests(): void {
  lastVideoProbe = null;
  lastRangeSelfTest = null;
}

function canPlay(video: HTMLVideoElement | null, mime: string): string {
  if (!video || typeof video.canPlayType !== 'function') return 'unavailable';
  try {
    return video.canPlayType(mime) || 'no';
  } catch {
    return 'error';
  }
}

export function probeWebViewCodecSupport(): CodecSupportReport {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const video =
    typeof document !== 'undefined' && typeof document.createElement === 'function'
      ? document.createElement('video')
      : null;

  const h264Baseline = canPlay(video, 'video/mp4; codecs="avc1.42E01E"');
  const h264Main = canPlay(video, 'video/mp4; codecs="avc1.4D401F"');
  const h264High = canPlay(video, 'video/mp4; codecs="avc1.640028"');
  const webmVp8 = canPlay(video, 'video/webm; codecs="vp8"');
  const webmVp9 = canPlay(video, 'video/webm; codecs="vp9"');

  const isSupported = (v: string) => v === 'probably' || v === 'maybe';
  const supportsH264 =
    isSupported(h264Baseline) || isSupported(h264Main) || isSupported(h264High);
  const supportsWebm = isSupported(webmVp8) || isSupported(webmVp9);
  const recommendedFormat: 'mp4' | 'webm' = !supportsH264 && supportsWebm ? 'webm' : 'mp4';

  return {
    userAgent,
    h264Baseline,
    h264Main,
    h264High,
    webmVp8,
    webmVp9,
    supportsH264,
    supportsWebm,
    recommendedFormat,
  };
}

export function identifyMagicBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) return '空响应';
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'MP4 (ftyp)';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'WebM/MKV (EBML)';
  }
  if (bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return 'Ogg/OGV';
  }
  if (bytes[0] === 0x3c || bytes[0] === 0x7b) {
    return '疑似 HTML/JSON 文本';
  }
  return '未知头字节';
}

export function bytesToHexPreview(bytes: Uint8Array, maxBytes = 16): string {
  const slice = bytes.subarray(0, Math.min(maxBytes, bytes.length));
  return Array.from(slice)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export async function probeMediaStreamRange(url: string): Promise<StreamRangeProbeResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), 5000)
    : null;
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-63' },
      cache: 'no-store',
      signal: controller?.signal,
    });
    const contentType = resp.headers.get('content-type') || '';
    const contentRange = resp.headers.get('content-range') || '';
    const contentLength = resp.headers.get('content-length') || '';
    const buf = new Uint8Array(await resp.arrayBuffer());
    const sample = buf.subarray(0, Math.min(64, buf.length));
    return {
      url,
      ok: resp.ok,
      status: resp.status,
      contentType,
      contentRange,
      contentLength,
      bytesReceived: buf.byteLength,
      headHex: bytesToHexPreview(sample, 16),
      magicLabel: identifyMagicBytes(sample),
      error: '',
      probedAt: Date.now(),
    };
  } catch (err) {
    return {
      url,
      ok: false,
      status: 0,
      contentType: '',
      contentRange: '',
      contentLength: '',
      bytesReceived: 0,
      headHex: '',
      magicLabel: '',
      error: err instanceof Error ? err.message : String(err),
      probedAt: Date.now(),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function recordLastVideoProbe(record: LastVideoProbeRecord): void {
  lastVideoProbe = record;
}

export function getLastVideoProbe(): LastVideoProbeRecord | null {
  return lastVideoProbe;
}

export function formatFrontendProbeSection(): string {
  const codecs = probeWebViewCodecSupport();
  const lines = [
    '',
    '[6] WebView 前端媒体探针',
    `UA: ${codecs.userAgent}`,
    `canPlayType H.264 Baseline (avc1.42E01E): ${codecs.h264Baseline}`,
    `canPlayType H.264 Main     (avc1.4D401F): ${codecs.h264Main}`,
    `canPlayType H.264 High     (avc1.640028): ${codecs.h264High}`,
    `canPlayType WebM VP8       (vp8): ${codecs.webmVp8}`,
    `canPlayType WebM VP9       (vp9): ${codecs.webmVp9}`,
    `推荐转码目标: ${codecs.recommendedFormat.toUpperCase()}`,
  ];
  if (lastRangeSelfTest) {
    if (lastRangeSelfTest.error) {
      lines.push(
        `Range 内核自检: ERROR (${lastRangeSelfTest.elapsedMs}ms) ${lastRangeSelfTest.error} -> 保持 0-offset 模式`,
      );
    } else {
      lines.push(
        `Range 内核自检: ${lastRangeSelfTest.verdict} | HTTP=${lastRangeSelfTest.httpStatus} | body="${lastRangeSelfTest.rawText}" (${lastRangeSelfTest.elapsedMs}ms) -> ${lastRangeSelfTest.needsPreSeek ? '切换 pre-seek' : '保持 0-offset'}`,
      );
    }
  } else {
    lines.push('Range 内核自检: （尚未执行）');
  }
  if (lastVideoProbe) {
    const kindTag = lastVideoProbe.kind ? ` [${lastVideoProbe.kind}]` : '';
    lines.push(
      `最近视频报错: 「${lastVideoProbe.title}」${kindTag} ${lastVideoProbe.mediaErrorLabel} (code=${lastVideoProbe.mediaErrorCode})`,
    );
    if (lastVideoProbe.preProbeReason) {
      const elapsedPart =
        typeof lastVideoProbe.preProbeElapsedMs === 'number'
          ? ` (${lastVideoProbe.preProbeElapsedMs}ms)`
          : '';
      lines.push(`前置快检原因: ${lastVideoProbe.preProbeReason}${elapsedPart}`);
    }
    const s = lastVideoProbe.stream;
    if (s) {
      if (s.error) {
        lines.push(`Range(0-63) 探测异常: ${s.error}`);
      } else {
        lines.push(
          `Range(0-63) HTTP=${s.status} | Type=${s.contentType || '-'} | Content-Range=${s.contentRange || '-'} | bytes=${s.bytesReceived}`,
        );
        lines.push(`头部 16B Hex: ${s.headHex || '-'} (${s.magicLabel || '无'})`);
      }
    }
  } else {
    lines.push('最近视频报错: （暂无）');
  }
  return lines.join('\n') + '\n';
}
