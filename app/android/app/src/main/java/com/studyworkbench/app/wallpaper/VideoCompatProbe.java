package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Android WebView 安全硬解视频兼容性探测器：
 * 1. 容器为标准 MP4（排除 MKV/MOV/AVI/WebM/3GP/OGV/TS，头含 ftyp 盒）；
 * 2. 视频编码严格为 video/avc (H.264)；
 * 3. 8-bit 4:2:0 非 HDR（排除 High10/High422/High444 与 ST2084/HLG）；
 * 4. 偶数宽高且长边 <= 1920，帧率 <= 60fps；
 * 5. 排除可能导致 WebView 失败的非 AAC 音轨（如 Opus/Vorbis/AC3/FLAC）；
 * 6. 本机 MediaCodecList 存在支持该尺寸的 video/avc 解码器。
 */
public final class VideoCompatProbe {
    public static final int MAX_SAFE_DIM = 1920;
    public static final float MAX_SAFE_FPS = 60.5f;

    private VideoCompatProbe() {}

    public static final class ProbeResult {
        public final boolean compatible;
        public final String reason;
        public final int width;
        public final int height;
        public final int rotation;
        public final float frameRate;
        public final long durationMs;
        public final String videoMime;

        public ProbeResult(
            boolean compatible,
            String reason,
            int width,
            int height,
            long durationMs,
            String videoMime
        ) {
            this(compatible, reason, width, height, 0, 0f, durationMs, videoMime);
        }

        public ProbeResult(
            boolean compatible,
            String reason,
            int width,
            int height,
            int rotation,
            float frameRate,
            long durationMs,
            String videoMime
        ) {
            this.compatible = compatible;
            this.reason = reason;
            this.width = width;
            this.height = height;
            this.rotation = rotation;
            this.frameRate = frameRate;
            this.durationMs = Math.max(0L, durationMs);
            this.videoMime = videoMime != null ? videoMime : "";
        }
    }

    public static boolean hasValidVideoMagic(File file) {
        if (file == null || !file.exists() || file.length() < 12) return false;
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] head = new byte[16];
            int total = 0;
            while (total < head.length) {
                int n = fis.read(head, total, head.length - total);
                if (n < 0) break;
                total += n;
            }
            return MpkgContainerParser.hasValidVideoContainerMagic(head, total);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static ProbeResult probeFile(File file, String originalFileName) {
        return probeFileInternal(file, originalFileName, false, true);
    }

    /** 极速探测（不启动 MediaMetadataRetriever，仅读容器头与 MediaExtractor 元数据，耗时 10~80ms） */
    public static ProbeResult probeFileFast(File file, String originalFileName, boolean allowWebmPlayback) {
        return probeFileInternal(file, originalFileName, allowWebmPlayback, false);
    }

    private static ProbeResult probeFileInternal(
        File file,
        String originalFileName,
        boolean allowWebmPlayback,
        boolean allowRetrieverFallback
    ) {
        if (file == null || !file.exists() || file.length() < 32) {
            return new ProbeResult(false, "视频文件为空或损坏", 0, 0, 0L, "");
        }
        byte[] head = readFileHeader(file, 32);
        String ext = extensionOf(originalFileName);
        boolean mp4Container = (ext.isEmpty() || ".mp4".equals(ext) || ".m4v".equals(ext)) && hasMp4Ftyp(head, head.length);
        boolean webmContainer = ".webm".equals(ext) && hasWebmEbml(head, head.length);
        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(file.getAbsolutePath());
            ProbeResult res = inspectExtractor(extractor, mp4Container, webmContainer, allowWebmPlayback, originalFileName, 0L);
            if (allowRetrieverFallback && res.durationMs <= 0L && res.width > 0) {
                long fallbackDurationMs = readDurationFromRetriever(null, null, file.getAbsolutePath(), null, 0L, -1L);
                if (fallbackDurationMs > 0L) {
                    return new ProbeResult(res.compatible, res.reason, res.width, res.height, res.rotation, res.frameRate, fallbackDurationMs, res.videoMime);
                }
            }
            return res;
        } catch (Throwable e) {
            return new ProbeResult(false, "MediaExtractor 无法解析该视频容器", 0, 0, 0L, "");
        } finally {
            try {
                extractor.release();
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }

    public static ProbeResult probeUri(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String originalFileName
    ) {
        return probeUriInternal(ctx, uri, sliceOffset, sliceLength, originalFileName, false, true);
    }

    /** 极速 URI 探测（不启动 MediaMetadataRetriever，仅读容器头与 MediaExtractor 元数据） */
    public static ProbeResult probeUriFast(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String originalFileName,
        boolean allowWebmPlayback
    ) {
        return probeUriInternal(ctx, uri, sliceOffset, sliceLength, originalFileName, allowWebmPlayback, false);
    }

    private static ProbeResult probeUriInternal(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String originalFileName,
        boolean allowWebmPlayback,
        boolean allowRetrieverFallback
    ) {
        // 先独立打开/关闭一次描述符检测容器魔数，避免关闭后续 MediaExtractor 正在使用的共享 FD
        byte[] head = readUriHeader(ctx, uri, sliceOffset, sliceLength, 32);
        String ext = extensionOf(originalFileName);
        boolean mp4Container = (ext.isEmpty() || ".mp4".equals(ext) || ".m4v".equals(ext)) && hasMp4Ftyp(head, head.length);
        boolean webmContainer = ".webm".equals(ext) && hasWebmEbml(head, head.length);
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) {
                return new ProbeResult(false, "无法打开媒体描述符", 0, 0, 0L, "");
            }
            long start = Math.max(0L, afd.getStartOffset()) + Math.max(0L, sliceOffset);
            long len = sliceLength > 0 ? sliceLength : afd.getLength();

            MediaExtractor extractor = new MediaExtractor();
            try {
                if (len > 0) {
                    extractor.setDataSource(afd.getFileDescriptor(), start, len);
                } else {
                    extractor.setDataSource(ctx, uri, null);
                }
                ProbeResult res = inspectExtractor(extractor, mp4Container, webmContainer, allowWebmPlayback, originalFileName, 0L);
                if (allowRetrieverFallback && res.durationMs <= 0L && res.width > 0) {
                    long fallbackDurationMs = readDurationFromRetriever(ctx, uri, null, afd, start, len);
                    if (fallbackDurationMs > 0L) {
                        return new ProbeResult(res.compatible, res.reason, res.width, res.height, res.rotation, res.frameRate, fallbackDurationMs, res.videoMime);
                    }
                }
                return res;
            } finally {
                try {
                    extractor.release();
                } catch (Throwable ignored) {
                    // ignore
                }
            }
        } catch (Throwable e) {
            return new ProbeResult(false, "视频格式暂不被系统原生解析器识别，需转码优化", 0, 0, 0L, "");
        }
    }

    private static ProbeResult inspectExtractor(
        MediaExtractor extractor,
        boolean isMp4Container,
        boolean isWebmContainer,
        boolean allowWebmPlayback,
        String originalFileName,
        long fallbackDurationMs
    ) {
        int trackCount = extractor.getTrackCount();
        if (trackCount <= 0) {
            return new ProbeResult(false, "未检测到媒体轨道", 0, 0, fallbackDurationMs, "");
        }

        String videoMime = "";
        int width = 0;
        int height = 0;
        int rotation = 0;
        int profile = -1;
        int colorTransfer = -1;
        float frameRate = 0f;
        long durationMs = fallbackDurationMs;
        boolean hasVideo = false;
        String badMp4AudioMime = null;
        String badWebmAudioMime = null;

        for (int i = 0; i < trackCount; i++) {
            MediaFormat fmt = extractor.getTrackFormat(i);
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime == null) continue;
            String lower = mime.toLowerCase(Locale.US);
            if (lower.startsWith("video/") && !hasVideo) {
                hasVideo = true;
                videoMime = lower;
                if (fmt.containsKey(MediaFormat.KEY_WIDTH)) width = fmt.getInteger(MediaFormat.KEY_WIDTH);
                if (fmt.containsKey(MediaFormat.KEY_HEIGHT)) height = fmt.getInteger(MediaFormat.KEY_HEIGHT);
                if (fmt.containsKey(MediaFormat.KEY_ROTATION)) rotation = fmt.getInteger(MediaFormat.KEY_ROTATION);
                if (fmt.containsKey(MediaFormat.KEY_PROFILE)) profile = fmt.getInteger(MediaFormat.KEY_PROFILE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && fmt.containsKey(MediaFormat.KEY_COLOR_TRANSFER)) {
                    colorTransfer = fmt.getInteger(MediaFormat.KEY_COLOR_TRANSFER);
                }
                if (fmt.containsKey(MediaFormat.KEY_FRAME_RATE)) {
                    try {
                        frameRate = fmt.getInteger(MediaFormat.KEY_FRAME_RATE);
                    } catch (Throwable ignored) {
                        try {
                            frameRate = fmt.getFloat(MediaFormat.KEY_FRAME_RATE);
                        } catch (Throwable ignored2) {
                            frameRate = 0f;
                        }
                    }
                }
                if (fmt.containsKey(MediaFormat.KEY_DURATION)) {
                    long us = fmt.getLong(MediaFormat.KEY_DURATION);
                    if (us > 0) durationMs = Math.max(durationMs, us / 1000L);
                }
            } else if (lower.startsWith("audio/")) {
                if (!"audio/mp4a-latm".equals(lower)) {
                    badMp4AudioMime = lower;
                }
                if (!"audio/opus".equals(lower) && !"audio/vorbis".equals(lower)) {
                    badWebmAudioMime = lower;
                }
            }
        }

        if (!hasVideo) {
            return new ProbeResult(false, "不包含视频轨道", 0, 0, rotation, frameRate, durationMs, "");
        }

        // 仅前置播放快检允许直接放行合规 WebM（VP8/VP9）；导入仓库路径保持严格 MP4 契约
        if (allowWebmPlayback && isWebmContainer) {
            if (!"video/x-vnd.on2.vp8".equals(videoMime) && !"video/x-vnd.on2.vp9".equals(videoMime)) {
                return new ProbeResult(false, "WebM 视频编码为 " + videoMime + "，需转码优化", width, height, rotation, frameRate, durationMs, videoMime);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                if (colorTransfer == MediaFormat.COLOR_TRANSFER_ST2084
                    || colorTransfer == MediaFormat.COLOR_TRANSFER_HLG) {
                    return new ProbeResult(false, "HDR 色彩空间，需转为 8-bit SDR", width, height, rotation, frameRate, durationMs, videoMime);
                }
            }
            if (width <= 0 || height <= 0 || (width % 2 != 0) || (height % 2 != 0)) {
                return new ProbeResult(false, "分辨率无效或为奇数 (" + width + "x" + height + ")", width, height, rotation, frameRate, durationMs, videoMime);
            }
            if (Math.max(width, height) > MAX_SAFE_DIM) {
                return new ProbeResult(false, "分辨率超过 1080p 安全上限 (" + width + "x" + height + ")", width, height, rotation, frameRate, durationMs, videoMime);
            }
            if (frameRate > MAX_SAFE_FPS) {
                return new ProbeResult(false, "帧率过高 (" + Math.round(frameRate) + "fps)", width, height, rotation, frameRate, durationMs, videoMime);
            }
            if (badWebmAudioMime != null) {
                return new ProbeResult(false, "含不兼容音轨 (" + badWebmAudioMime + ")，需转码优化", width, height, rotation, frameRate, durationMs, videoMime);
            }
            return new ProbeResult(true, "符合 WebView WebM 直接播放标准", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (!isMp4Container) {
            String ext = extensionOf(originalFileName);
            return new ProbeResult(false, "非标准 MP4 容器（" + (ext.isEmpty() ? "未知封装" : ext) + "），需转码优化", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (!"video/avc".equals(videoMime)) {
            String msg;
            if ("video/hevc".equals(videoMime)) {
                msg = "HEVC/H.265 编码（video/hevc），需转码优化";
            } else if ("video/av01".equals(videoMime)) {
                msg = "AV1 编码（video/av01），需转码优化";
            } else {
                msg = "编码为 " + videoMime + "，需转码优化";
            }
            return new ProbeResult(false, msg, width, height, rotation, frameRate, durationMs, videoMime);
        }

        // 排除 10-bit / 4:2:2 / 4:4:4
        if (profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh10) {
            return new ProbeResult(false, "H.264 10-bit（High10）编码，需转码优化", width, height, rotation, frameRate, durationMs, videoMime);
        }
        if (profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh422
            || profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh444) {
            return new ProbeResult(false, "H.264 非 4:2:0 色度采样，需转码优化", width, height, rotation, frameRate, durationMs, videoMime);
        }

        // 排除 HDR (ST2084 / HLG)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            if (colorTransfer == MediaFormat.COLOR_TRANSFER_ST2084
                || colorTransfer == MediaFormat.COLOR_TRANSFER_HLG) {
                return new ProbeResult(false, "HDR 色彩空间，需转为 8-bit SDR", width, height, rotation, frameRate, durationMs, videoMime);
            }
        }

        if (width <= 0 || height <= 0 || (width % 2 != 0) || (height % 2 != 0)) {
            return new ProbeResult(false, "分辨率无效或为奇数 (" + width + "x" + height + ")", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (Math.max(width, height) > MAX_SAFE_DIM) {
            return new ProbeResult(false, "分辨率超过 1080p 安全上限 (" + width + "x" + height + ")", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (frameRate > MAX_SAFE_FPS) {
            return new ProbeResult(false, "帧率过高 (" + Math.round(frameRate) + "fps)", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (badMp4AudioMime != null) {
            return new ProbeResult(false, "含高风险音轨 (" + badMp4AudioMime + ")，需移除音轨", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (!deviceSupportsAvc(width, height)) {
            return new ProbeResult(false, "本机解码器不支持该尺寸的 H.264", width, height, rotation, frameRate, durationMs, videoMime);
        }

        return new ProbeResult(true, "符合 WebView 安全硬解标准", width, height, rotation, frameRate, durationMs, videoMime);
    }

    private static boolean deviceSupportsAvc(int width, int height) {
        try {
            MediaCodecList list = new MediaCodecList(MediaCodecList.REGULAR_CODECS);
            for (MediaCodecInfo info : list.getCodecInfos()) {
                if (info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if ("video/avc".equalsIgnoreCase(type)) {
                        MediaCodecInfo.CodecCapabilities caps = info.getCapabilitiesForType(type);
                        MediaCodecInfo.VideoCapabilities vCaps = caps.getVideoCapabilities();
                        if (vCaps != null && vCaps.isSizeSupported(width, height)) {
                            return true;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // 部分精简 ROM 查询异常时退回保守通过
            return true;
        }
        return false;
    }

    private static byte[] readFileHeader(File file, int maxBytes) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] head = new byte[maxBytes];
            int total = 0;
            while (total < maxBytes) {
                int n = fis.read(head, total, maxBytes - total);
                if (n < 0) break;
                total += n;
            }
            return total == maxBytes ? head : java.util.Arrays.copyOf(head, total);
        } catch (Throwable e) {
            return new byte[0];
        }
    }

    private static byte[] readUriHeader(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        int maxBytes
    ) {
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) return new byte[0];
            long base = Math.max(0L, afd.getStartOffset());
            long relOff = Math.max(0L, sliceOffset);
            long len = sliceLength > 0 ? sliceLength : afd.getLength();
            int toRead = (int) Math.min((long) maxBytes, len > 0 ? len : (long) maxBytes);
            try (FileInputStream fis = afd.createInputStream()) {
                if (relOff > 0) {
                    boolean seeked = false;
                    try {
                        fis.getChannel().position(base + relOff);
                        seeked = true;
                    } catch (IOException ignored) {
                        seeked = false;
                    }
                    if (!seeked) skipFully(fis, relOff);
                }
                byte[] head = new byte[toRead];
                int total = 0;
                while (total < toRead) {
                    int n = fis.read(head, total, toRead - total);
                    if (n < 0) break;
                    total += n;
                }
                return total == toRead ? head : java.util.Arrays.copyOf(head, total);
            }
        } catch (Throwable e) {
            return new byte[0];
        }
    }

    private static boolean hasWebmEbml(byte[] head, int count) {
        if (count < 4) return false;
        return (head[0] & 0xFF) == 0x1A
            && (head[1] & 0xFF) == 0x45
            && (head[2] & 0xFF) == 0xDF
            && (head[3] & 0xFF) == 0xA3;
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long remaining = bytes;
        byte[] discard = new byte[4096];
        while (remaining > 0) {
            long skipped = in.skip(remaining);
            if (skipped > 0) {
                remaining -= skipped;
            } else {
                int r = in.read(discard, 0, (int) Math.min(discard.length, remaining));
                if (r < 0) break;
                remaining -= r;
            }
        }
    }

    private static boolean hasMp4Ftyp(byte[] head, int count) {
        if (count < 12) return false;
        String boxType = new String(head, 4, 4, StandardCharsets.US_ASCII);
        if (!"ftyp".equals(boxType)) return false;
        String majorBrand = new String(head, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.US);
        // 排除 QuickTime qt 等非标准 MP4 品牌
        return !majorBrand.startsWith("qt");
    }

    private static long readDurationFromRetriever(
        Context ctx,
        Uri uri,
        String path,
        AssetFileDescriptor afd,
        long start,
        long len
    ) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            if (path != null) {
                retriever.setDataSource(path);
            } else if (afd != null && len > 0) {
                retriever.setDataSource(afd.getFileDescriptor(), start, len);
            } else if (ctx != null && uri != null) {
                retriever.setDataSource(ctx, uri);
            } else {
                return 0L;
            }
            String durStr = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (durStr != null && !durStr.isEmpty()) {
                return Math.max(0L, Long.parseLong(durStr));
            }
        } catch (Throwable ignored) {
            // ignore
        } finally {
            try {
                retriever.release();
            } catch (Throwable ignored) {
                // ignore
            }
        }
        return 0L;
    }

    private static String extensionOf(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot).toLowerCase(Locale.US) : "";
    }
}
