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
        if (file == null || !file.exists() || file.length() < 32) {
            return new ProbeResult(false, "视频文件为空或损坏", 0, 0, 0L, "");
        }
        boolean mp4Container = isMp4Header(file, originalFileName);
        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(file.getAbsolutePath());
            long fallbackDurationMs = readDurationFromRetriever(null, null, file.getAbsolutePath(), null, 0L, -1L);
            return inspectExtractor(extractor, mp4Container, originalFileName, fallbackDurationMs);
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
        // 先独立打开/关闭一次描述符检测 ftyp 头，避免关闭后续 MediaExtractor 正在使用的共享 FD
        boolean mp4Container = isMp4HeaderFromUri(ctx, uri, sliceOffset, sliceLength, originalFileName);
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
                long fallbackDurationMs = readDurationFromRetriever(ctx, uri, null, afd, start, len);
                return inspectExtractor(extractor, mp4Container, originalFileName, fallbackDurationMs);
            } finally {
                try {
                    extractor.release();
                } catch (Throwable ignored) {
                    // ignore
                }
            }
        } catch (Throwable e) {
            return new ProbeResult(false, "视频格式暂不被系统原生解析器识别，需转码", 0, 0, 0L, "");
        }
    }

    private static ProbeResult inspectExtractor(
        MediaExtractor extractor,
        boolean isMp4Container,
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
        String badAudioMime = null;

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
                    badAudioMime = lower;
                }
            }
        }

        if (!hasVideo) {
            return new ProbeResult(false, "不包含视频轨道", 0, 0, rotation, frameRate, durationMs, "");
        }

        if (!isMp4Container) {
            String ext = extensionOf(originalFileName);
            return new ProbeResult(false, "非标准 MP4 容器（" + (ext.isEmpty() ? "未知封装" : ext) + "）", width, height, rotation, frameRate, durationMs, videoMime);
        }

        if (!"video/avc".equals(videoMime)) {
            return new ProbeResult(false, "编码为 " + videoMime + "，需转码为 H.264", width, height, rotation, frameRate, durationMs, videoMime);
        }

        // 排除 10-bit / 4:2:2 / 4:4:4
        if (profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh10
            || profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh422
            || profile == MediaCodecInfo.CodecProfileLevel.AVCProfileHigh444) {
            return new ProbeResult(false, "高色深/非 4:2:0 H.264 Profile (" + profile + ")", width, height, rotation, frameRate, durationMs, videoMime);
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

        if (badAudioMime != null) {
            return new ProbeResult(false, "含高风险音轨 (" + badAudioMime + ")，需移除音轨", width, height, rotation, frameRate, durationMs, videoMime);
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

    private static boolean isMp4Header(File file, String originalFileName) {
        String ext = extensionOf(originalFileName);
        if (!ext.isEmpty() && !".mp4".equals(ext) && !".m4v".equals(ext)) {
            return false;
        }
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] head = new byte[32];
            int n = fis.read(head);
            return hasMp4Ftyp(head, n);
        } catch (Throwable e) {
            return false;
        }
    }

    private static boolean isMp4HeaderFromUri(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String originalFileName
    ) {
        String ext = extensionOf(originalFileName);
        if (!ext.isEmpty() && !".mp4".equals(ext) && !".m4v".equals(ext)) {
            return false;
        }
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) return false;
            long base = Math.max(0L, afd.getStartOffset());
            long relOff = Math.max(0L, sliceOffset);
            long len = sliceLength > 0 ? sliceLength : afd.getLength();
            int toRead = (int) Math.min(32L, len > 0 ? len : 32L);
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
                return hasMp4Ftyp(head, total);
            }
        } catch (Throwable e) {
            return false;
        }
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
