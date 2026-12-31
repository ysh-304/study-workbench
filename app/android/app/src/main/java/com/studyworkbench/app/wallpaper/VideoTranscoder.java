package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;

import com.arthenica.ffmpegkit.FFmpegKit;
import com.arthenica.ffmpegkit.FFmpegSession;
import com.arthenica.ffmpegkit.ReturnCode;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 基于内置 FFmpeg (16KB 页对齐 GPL/libx264) 的动态壁纸自动转码器：
 * - 单一活动会话护栏，支持用户随时取消并清理临时文件；
 * - 强制输出全机型 WebView 100% 通杀 H.264 8-bit yuv420p High@L4.1 + faststart + 无音轨 MP4；
 * - 使用 executeWithArgumentsAsync 避免中文文件名/空格转义问题。
 */
public final class VideoTranscoder {
    private static final int COPY_BUF_SIZE = 64 * 1024;
    private static final long PROGRESS_THROTTLE_MS = 240L;

    public interface ProgressListener {
        void onProgress(String phase, int percent, String message);
    }

    public static final class TranscodeResult {
        public final boolean success;
        public final boolean cancelled;
        public final String errorMessage;

        private TranscodeResult(boolean success, boolean cancelled, String errorMessage) {
            this.success = success;
            this.cancelled = cancelled;
            this.errorMessage = errorMessage;
        }

        static TranscodeResult ok() {
            return new TranscodeResult(true, false, "");
        }

        static TranscodeResult cancelled() {
            return new TranscodeResult(false, true, "已取消转码");
        }

        static TranscodeResult fail(String msg) {
            return new TranscodeResult(false, false, msg != null && !msg.isEmpty() ? msg : "转码失败");
        }
    }

    private final Context appContext;
    private final AtomicReference<Long> activeSessionId = new AtomicReference<>(null);
    private final AtomicBoolean cancelFlag = new AtomicBoolean(false);
    private final AtomicReference<File> activeTmpIn = new AtomicReference<>(null);
    private final AtomicReference<File> activeTmpOut = new AtomicReference<>(null);

    public VideoTranscoder(Context context) {
        this.appContext = context.getApplicationContext();
    }

    public void cancelActive() {
        cancelFlag.set(true);
        Long sid = activeSessionId.getAndSet(null);
        if (sid != null) {
            try {
                FFmpegKit.cancel(sid);
            } catch (Exception ignored) {
                // ignore
            }
        }
        NativeWallpaperRepository.deleteQuietly(activeTmpOut.getAndSet(null));
        NativeWallpaperRepository.deleteQuietly(activeTmpIn.getAndSet(null));
    }

    /** 将 Uri（可为 .mpkg 内部切片）先流式落地为临时文件，再执行 FFmpeg 转码输出至 tmpOutFile */
    public TranscodeResult transcodeUriToFile(
        Uri sourceUri,
        long sliceOffset,
        long sliceLength,
        long durationMs,
        File tmpOutFile,
        ProgressListener listener
    ) {
        cancelActive();
        cancelFlag.set(false);
        activeTmpOut.set(tmpOutFile);

        File inDir = new File(appContext.getCacheDir(), "wp_transcode_in");
        if (!inDir.exists() && !inDir.mkdirs()) {
            return TranscodeResult.fail("无法创建临时解码缓存目录");
        }
        File tmpIn = new File(inDir, "src_" + System.nanoTime() + ".bin");
        activeTmpIn.set(tmpIn);

        try {
            if (listener != null) listener.onProgress("extracting", 6, "正在读取源视频…");
            copyUriSliceToFile(sourceUri, sliceOffset, sliceLength, tmpIn, listener);
            if (cancelFlag.get()) {
                return TranscodeResult.cancelled();
            }
            return runFfmpeg(tmpIn, durationMs, tmpOutFile, listener);
        } catch (IOException e) {
            return TranscodeResult.fail("读取源视频失败：" + e.getMessage());
        } finally {
            activeTmpIn.set(null);
            NativeWallpaperRepository.deleteQuietly(tmpIn);
            activeTmpOut.set(null);
        }
    }

    /** 对已有本地文件执行 FFmpeg 转码输出至 tmpOutFile */
    public TranscodeResult transcodeFileToFile(
        File inputFile,
        long durationMs,
        File tmpOutFile,
        ProgressListener listener
    ) {
        cancelActive();
        cancelFlag.set(false);
        activeTmpOut.set(tmpOutFile);
        try {
            return runFfmpeg(inputFile, durationMs, tmpOutFile, listener);
        } finally {
            activeTmpOut.set(null);
        }
    }

    private TranscodeResult runFfmpeg(
        File inputFile,
        long durationMs,
        File tmpOutFile,
        ProgressListener listener
    ) {
        if (listener != null) {
            listener.onProgress("transcoding", 20, "正在转换为 WebView 兼容 H.264 视频…");
        }

        String[] args = new String[] {
            "-y",
            "-i", inputFile.getAbsolutePath(),
            "-map", "0:v:0",
            "-an",
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-profile:v", "high",
            "-level", "4.1",
            "-vf", "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-r", "30",
            "-crf", "20",
            "-preset", "veryfast",
            "-movflags", "+faststart",
            tmpOutFile.getAbsolutePath(),
        };

        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<FFmpegSession> sessionRef = new AtomicReference<>(null);
        AtomicLong lastEmitMs = new AtomicLong(0L);

        FFmpegSession session = FFmpegKit.executeWithArgumentsAsync(
            args,
            completed -> {
                sessionRef.set(completed);
                activeSessionId.compareAndSet(completed.getSessionId(), null);
                latch.countDown();
            },
            log -> {
                // 不刷爆控制台，仅在失败时取 session.getOutput() 尾部
            },
            statistics -> {
                if (listener == null || cancelFlag.get()) return;
                long now = System.currentTimeMillis();
                long prev = lastEmitMs.get();
                if (now - prev < PROGRESS_THROTTLE_MS) return;
                if (!lastEmitMs.compareAndSet(prev, now)) return;

                double timeMs = statistics.getTime();
                int pct;
                if (durationMs > 0 && timeMs >= 0) {
                    double ratio = Math.min(1.0, Math.max(0.0, timeMs / (double) durationMs));
                    pct = 20 + (int) Math.round(ratio * 75.0);
                } else {
                    pct = 55;
                }
                listener.onProgress("transcoding", Math.min(95, pct), "正在优化视频编码（" + pct + "%）…");
            }
        );

        activeSessionId.set(session.getSessionId());

        try {
            latch.await();
        } catch (InterruptedException e) {
            cancelActive();
            Thread.currentThread().interrupt();
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return TranscodeResult.cancelled();
        }

        if (cancelFlag.get()) {
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return TranscodeResult.cancelled();
        }

        FFmpegSession finished = sessionRef.get() != null ? sessionRef.get() : session;
        ReturnCode rc = finished.getReturnCode();
        if (ReturnCode.isCancel(rc)) {
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return TranscodeResult.cancelled();
        }
        if (ReturnCode.isSuccess(rc) && tmpOutFile.exists() && tmpOutFile.length() > 0) {
            if (listener != null) listener.onProgress("finalizing", 98, "正在保存并建立缓存…");
            return TranscodeResult.ok();
        }

        String tail = extractLogTail(finished.getOutput());
        NativeWallpaperRepository.deleteQuietly(tmpOutFile);
        return TranscodeResult.fail("FFmpeg 转码失败：" + tail);
    }

    private void copyUriSliceToFile(
        Uri sourceUri,
        long sliceOffset,
        long sliceLength,
        File target,
        ProgressListener listener
    ) throws IOException {
        try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(sourceUri, "r")) {
            if (afd == null) throw new IOException("无法打开源文件");
            long base = Math.max(0L, afd.getStartOffset());
            long relOff = Math.max(0L, sliceOffset);
            long totalExpected = sliceLength > 0 ? sliceLength : afd.getLength();

            try (FileInputStream fis = afd.createInputStream();
                 FileOutputStream fos = new FileOutputStream(target)) {
                if (relOff > 0) {
                    boolean seeked = false;
                    try {
                        FileChannel ch = fis.getChannel();
                        ch.position(base + relOff);
                        seeked = true;
                    } catch (IOException ignored) {
                        seeked = false;
                    }
                    // afd.createInputStream() 初始位置已在 base，不可寻址时仅跳过相对偏移 relOff
                    if (!seeked) skipFully(fis, relOff);
                }

                byte[] buf = new byte[COPY_BUF_SIZE];
                long copied = 0L;
                long lastPct = -1L;
                while (!cancelFlag.get()) {
                    int maxRead = buf.length;
                    if (sliceLength > 0) {
                        long rem = sliceLength - copied;
                        if (rem <= 0) break;
                        maxRead = (int) Math.min(buf.length, rem);
                    }
                    int n = fis.read(buf, 0, maxRead);
                    if (n < 0) break;
                    fos.write(buf, 0, n);
                    copied += n;

                    if (listener != null && totalExpected > 0) {
                        int pct = 6 + (int) Math.round(Math.min(1.0, (double) copied / totalExpected) * 14.0);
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

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long remaining = bytes;
        byte[] discard = new byte[16384];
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

    private static String extractLogTail(String output) {
        if (output == null || output.trim().isEmpty()) return "未知错误";
        String clean = output.trim();
        if (clean.length() <= 180) return clean.replace('\n', ' ');
        return clean.substring(clean.length() - 180).replace('\n', ' ');
    }
}
