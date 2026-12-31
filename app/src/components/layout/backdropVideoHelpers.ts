import {
  probeWebViewCodecSupport,
  recordLastVideoProbe,
  type CodecSupportReport,
  type StreamRangeProbeResult,
} from '../../core/mediaProbe';
import { describeVideoMediaError } from '../../core/wallpapers';
import type { WallpaperCompatProbeResult } from '../../native/wallpaperBridge';

export interface VideoErrorState {
  kind: 'media-error' | 'preprobe-incompatible' | 'stall-timeout';
  url: string;
  assetId: string;
  title: string;
  origin: 'native' | 'folder' | 'local-blob';
  optimized: boolean;
  label: string;
  code: number;
  detail: string;
  canRepair: boolean;
  codecs: CodecSupportReport;
  streamProbe: StreamRangeProbeResult | null;
  probeResult?: WallpaperCompatProbeResult | null;
}

interface BaseTarget {
  url: string;
  assetId: string;
  title: string;
  origin: 'native' | 'folder' | 'local-blob';
  optimized: boolean;
  nativeSupported: boolean;
}

export function buildPreProbeErrorState(
  target: BaseTarget,
  res: WallpaperCompatProbeResult,
): VideoErrorState {
  const codecs = probeWebViewCodecSupport();
  const reason = res.reason || '检测到编码或封装不受 WebView 兼容，需转码优化';
  recordLastVideoProbe({
    title: target.title,
    kind: 'preprobe-incompatible',
    mediaErrorCode: 0,
    mediaErrorLabel: 'PRE_PROBE_INCOMPATIBLE',
    preProbeReason: reason,
    preProbeElapsedMs: res.elapsedMs,
    codecs,
    stream: null,
  });
  return {
    kind: 'preprobe-incompatible',
    url: target.url,
    assetId: target.assetId,
    title: target.title,
    origin: target.origin,
    optimized: target.optimized,
    label: res.videoMime || '需转码优化',
    code: 0,
    detail: reason,
    canRepair:
      target.nativeSupported && (target.origin === 'folder' || target.origin === 'native'),
    codecs,
    streamProbe: null,
    probeResult: res,
  };
}

export function buildStallErrorState(
  target: BaseTarget,
  label: string,
  timeoutMs: number,
): VideoErrorState {
  const codecs = probeWebViewCodecSupport();
  const sec = Math.round(timeoutMs / 1000);
  recordLastVideoProbe({
    title: target.title,
    kind: 'stall-timeout',
    mediaErrorCode: 0,
    mediaErrorLabel: label,
    codecs,
    stream: null,
  });
  return {
    kind: 'stall-timeout',
    url: target.url,
    assetId: target.assetId,
    title: target.title,
    origin: target.origin,
    optimized: target.optimized,
    label,
    code: 0,
    detail: `加载超过 ${sec} 秒仍未出首帧（可能编码不兼容或容器尾部索引异常）`,
    canRepair:
      target.nativeSupported && (target.origin === 'folder' || target.origin === 'native'),
    codecs,
    streamProbe: null,
  };
}

export function buildMediaErrorState(
  target: BaseTarget,
  mediaErrorCode?: number,
  mediaErrorMessage?: string,
): VideoErrorState {
  const errInfo = describeVideoMediaError(mediaErrorCode, mediaErrorMessage);
  const codecs = probeWebViewCodecSupport();
  recordLastVideoProbe({
    title: target.title,
    kind: 'media-error',
    mediaErrorCode: errInfo.code,
    mediaErrorLabel: errInfo.label,
    codecs,
    stream: null,
  });
  return {
    kind: 'media-error',
    url: target.url,
    assetId: target.assetId,
    title: target.title,
    origin: target.origin,
    optimized: target.optimized,
    label: errInfo.label,
    code: errInfo.code,
    detail: errInfo.detail,
    canRepair:
      target.nativeSupported && (target.origin === 'folder' || target.origin === 'native'),
    codecs,
    streamProbe: null,
  };
}
