package com.studyworkbench.app.wallpaper;

import android.content.ContentResolver;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 壁纸模块公共 I/O、MIME/扩展名识别与安全辅助工具（纯 java.* 方法支持主机 JVM 直测）。
 */
final class MediaIoUtils {
    static final int COPY_BUF_SIZE = 64 * 1024;
    static final long MIN_FREE_SPACE_BYTES = 200L * 1024L * 1024L;
    private static final String DEFAULT_TITLE = "自定义壁纸";

    private MediaIoUtils() {}

    static boolean isValidWallpaperId(String id) {
        return id != null && id.matches("^[a-z0-9_]{12,32}$");
    }

    static String stableHash(String raw, int len) {
        String safeRaw = raw != null ? raw : "";
        int targetLen = Math.max(1, Math.min(64, len));
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(safeRaw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.substring(0, Math.min(targetLen, sb.length()));
        } catch (Exception e) {
            String hex = String.format(Locale.US, "%0" + targetLen + "x", safeRaw.hashCode() & 0xffffffffL);
            return hex.substring(0, Math.min(targetLen, hex.length()));
        }
    }

    static boolean isPackageFile(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.US);
        return lower.endsWith(".mpkg") || lower.endsWith(".pkg");
    }

    static boolean isGifNameOrMime(String name, String mimeType) {
        String lowerName = name != null ? name.toLowerCase(Locale.US) : "";
        String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.US) : "";
        return lowerName.endsWith(".gif") || "image/gif".equals(lowerMime);
    }

    static String classifyMediaKind(String name, String mimeType) {
        String lowerName = name != null ? name.toLowerCase(Locale.US) : "";
        String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.US) : "";
        if (lowerName.endsWith(".mp4") || lowerName.endsWith(".m4v") || lowerName.endsWith(".webm")
            || lowerName.endsWith(".mov") || lowerName.endsWith(".mkv") || lowerName.endsWith(".3gp")
            || lowerName.endsWith(".ogv") || lowerName.endsWith(".ts") || lowerName.endsWith(".avi")) {
            return "video";
        }
        if (lowerName.endsWith(".gif") || lowerName.endsWith(".webp") || lowerName.endsWith(".png")
            || lowerName.endsWith(".apng") || lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
            || lowerName.endsWith(".jfif") || lowerName.endsWith(".bmp") || lowerName.endsWith(".avif")
            || lowerName.endsWith(".heic") || lowerName.endsWith(".heif")) {
            return "image";
        }
        if (lowerMime.startsWith("video/")) return "video";
        if (lowerMime.startsWith("image/")) return "image";
        return null;
    }

    static String resolveMimeType(String name, String rawMime, String kind) {
        String lowerMime = rawMime != null ? rawMime.toLowerCase(Locale.US) : "";
        if (!lowerMime.isEmpty() && !"application/octet-stream".equals(lowerMime)) {
            return lowerMime;
        }
        String lower = name != null ? name.toLowerCase(Locale.US) : "";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".3gp")) return "video/3gpp";
        if (lower.endsWith(".ogv")) return "video/ogg";
        if (lower.endsWith(".avi")) return "video/x-msvideo";
        if (lower.endsWith(".ts")) return "video/mp2t";
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".avif")) return "image/avif";
        if (lower.endsWith(".bmp")) return "image/bmp";
        if (lower.endsWith(".heic")) return "image/heic";
        if (lower.endsWith(".heif")) return "image/heif";
        if (lower.endsWith(".png") || lower.endsWith(".apng")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".jfif")) return "image/jpeg";
        return "video".equals(kind) ? "video/mp4" : "image/jpeg";
    }

    static String stripExtension(String name) {
        return stripExtension(name, DEFAULT_TITLE);
    }

    static String stripExtension(String name, String fallback) {
        String safeFallback = (fallback != null && !fallback.isEmpty()) ? fallback : DEFAULT_TITLE;
        if (name == null || name.isEmpty()) return safeFallback;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        return base.trim().isEmpty() ? safeFallback : base.trim();
    }

    static String extensionOf(String name) {
        return extensionOf(name, "");
    }

    static String extensionOf(String name, String fallback) {
        String safeFallback = fallback != null ? fallback : "";
        if (name == null || name.isEmpty()) return safeFallback;
        int dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot).toLowerCase(Locale.US) : safeFallback;
    }

    static String normalizeSafeVideoExt(String fileNameOrExt) {
        String ext = extensionOf(fileNameOrExt, ".mp4");
        switch (ext) {
            case ".mp4":
            case ".m4v":
            case ".webm":
            case ".mov":
            case ".mkv":
            case ".3gp":
            case ".ogv":
            case ".ts":
            case ".avi":
                return ext;
            default:
                return ".mp4";
        }
    }

    static String guessExtFromMime(String mime, String fallback) {
        if (mime == null) return fallback;
        String m = mime.toLowerCase(Locale.US);
        if (m.contains("mp4")) return ".mp4";
        if (m.contains("webm")) return ".webm";
        if (m.contains("quicktime")) return ".mov";
        if (m.contains("matroska")) return ".mkv";
        if (m.contains("gif")) return ".gif";
        if (m.contains("webp")) return ".webp";
        if (m.contains("png")) return ".png";
        if (m.contains("avif")) return ".avif";
        if (m.contains("heic")) return ".heic";
        if (m.contains("bmp")) return ".bmp";
        if (m.contains("jpeg") || m.contains("jpg")) return ".jpg";
        return fallback;
    }

    static String safeThrowableMsg(Throwable t, String fallback) {
        if (t == null) return fallback;
        String m = t.getMessage();
        if (m != null && !m.trim().isEmpty()) return m.trim();
        return fallback + "（" + t.getClass().getSimpleName() + "）";
    }

    static long skipFullyCounted(InputStream in, long bytes) throws IOException {
        if (bytes <= 0L) return 0L;
        long totalSkipped = 0L;
        long rem = bytes;
        byte[] discard = new byte[16384];
        while (rem > 0L) {
            long s = in.skip(rem);
            if (s > 0L) {
                long applied = Math.min(s, rem);
                totalSkipped += applied;
                rem -= applied;
            } else {
                int r = in.read(discard, 0, (int) Math.min(discard.length, rem));
                if (r < 0) break;
                totalSkipped += r;
                rem -= r;
            }
        }
        return totalSkipped;
    }

    static void skipFully(InputStream in, long bytes) throws IOException {
        skipFullyCounted(in, bytes);
    }

    static InputStream openBoundedStream(InputStream in, long maxBytes) {
        return new InputStream() {
            private long remaining = Math.max(0L, maxBytes);

            @Override
            public int read() throws IOException {
                if (remaining <= 0L) return -1;
                int b = in.read();
                if (b >= 0) remaining--;
                return b;
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                if (remaining <= 0L) return -1;
                int toRead = (int) Math.min(len, remaining);
                int n = in.read(b, off, toRead);
                if (n > 0) remaining -= n;
                return n;
            }
        };
    }

    static void copyFileToFile(File src, File dst, AtomicBoolean cancelFlag) throws IOException {
        try (FileInputStream fis = new FileInputStream(src);
             FileOutputStream fos = new FileOutputStream(dst)) {
            byte[] buf = new byte[COPY_BUF_SIZE];
            int n;
            while ((cancelFlag == null || !cancelFlag.get()) && (n = fis.read(buf)) >= 0) {
                fos.write(buf, 0, n);
            }
            fos.flush();
        }
    }

    static void copyUriSliceToFile(
        Context ctx,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        File outFile,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) throw new IOException("无法打开源文件");
            long base = Math.max(0L, afd.getStartOffset());
            long relOff = Math.max(0L, sliceOffset);
            long totalExpected = sliceLength > 0 ? sliceLength : afd.getLength();
            try (FileInputStream fis = afd.createInputStream();
                 FileOutputStream fos = new FileOutputStream(outFile)) {
                if (relOff > 0L) {
                    boolean seeked = false;
                    try {
                        FileChannel ch = fis.getChannel();
                        if (ch != null) {
                            ch.position(base + relOff);
                            seeked = true;
                        }
                    } catch (IOException | RuntimeException ignored) {
                        seeked = false;
                    }
                    // afd.createInputStream() 初始位置已在 base，不可寻址时仅跳过相对偏移 relOff
                    if (!seeked) skipFully(fis, relOff);
                }
                byte[] buf = new byte[COPY_BUF_SIZE];
                long copied = 0L;
                int lastPct = -1;
                while (cancelFlag == null || !cancelFlag.get()) {
                    int maxRead = buf.length;
                    if (sliceLength > 0L) {
                        long rem = sliceLength - copied;
                        if (rem <= 0L) break;
                        maxRead = (int) Math.min(buf.length, rem);
                    }
                    int n = fis.read(buf, 0, maxRead);
                    if (n < 0) break;
                    fos.write(buf, 0, n);
                    copied += n;
                    if (listener != null && totalExpected > 0L) {
                        int pct = 6 + (int) Math.round(Math.min(1.0, (double) copied / totalExpected) * 13.0);
                        if (pct != lastPct) {
                            lastPct = pct;
                            listener.onProgress("extracting", pct, "正在提取源视频（" + pct + "%）…");
                        }
                    }
                }
                fos.flush();
            }
        }
    }

    static void ensureEnoughDiskSpace(Context ctx, long expectedSrcBytes) throws IOException {
        long required = Math.max(
            MIN_FREE_SPACE_BYTES,
            expectedSrcBytes > 0L ? (long) (expectedSrcBytes * 2.5) : MIN_FREE_SPACE_BYTES
        );
        long cacheFree = ctx.getCacheDir().getUsableSpace();
        long filesFree = ctx.getFilesDir().getUsableSpace();
        long minFree = Math.min(cacheFree, filesFree);
        if (minFree < required) {
            long needMb = Math.max(1L, required / (1024L * 1024L));
            long availMb = Math.max(0L, minFree / (1024L * 1024L));
            throw new IOException("可用存储空间不足（需要约 " + needMb + " MB，当前可用 " + availMb + " MB），请先清理空间");
        }
    }

    static long resolveExpectedSourceBytes(Context ctx, Uri uri, long hintBytes) {
        if (hintBytes > 0L) return hintBytes;
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd != null && afd.getLength() > 0L) return afd.getLength();
        } catch (Throwable ignored) {
            // ignore
        }
        return -1L;
    }

    static File createTempInputFile(Context ctx, String id, String ext) throws IOException {
        File inDir = new File(ctx.getCacheDir(), "wp_transcode_in");
        if (!inDir.exists() && !inDir.mkdirs()) {
            throw new IOException("无法创建临时解码缓存目录");
        }
        String safeExt = (ext != null && ext.matches("^\\.[a-z0-9]{2,5}$")) ? ext : ".mp4";
        return NativeWallpaperRepository.resolveSafeChild(inDir, "src_" + id + "_" + System.nanoTime() + safeExt);
    }

    static String[] queryDisplayMeta(Context ctx, Uri uri) {
        String name = DEFAULT_TITLE;
        String mime = "";
        String size = "";
        ContentResolver resolver = ctx.getContentResolver();
        try {
            String t = resolver.getType(uri);
            if (t != null) mime = t;
        } catch (Throwable ignored) {
            // ignore
        }
        String[] cols = new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        try (Cursor c = resolver.query(uri, cols, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idxName = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int idxSize = c.getColumnIndex(OpenableColumns.SIZE);
                if (idxName >= 0 && !c.isNull(idxName)) {
                    String n = c.getString(idxName);
                    if (n != null && !n.trim().isEmpty()) name = n.trim();
                }
                if (idxSize >= 0 && !c.isNull(idxSize)) {
                    size = String.valueOf(c.getLong(idxSize));
                }
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return new String[] { name, mime, size };
    }
}
