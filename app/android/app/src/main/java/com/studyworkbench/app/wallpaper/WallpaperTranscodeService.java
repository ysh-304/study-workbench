package com.studyworkbench.app.wallpaper;

import android.app.Service;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 独立子进程视频转码服务（android:process=":transcoder"）：
 * - 一级：AndroidX Media3 Transformer 硬件加速转码（快、省电、零 FFmpeg 崩溃风险）；
 * - 二级：内置精简 16KB FFmpeg (libx264，限线程与内存) 软解兜底；
 * - 即使遇到 SIGSEGV / SIGABRT / lmkd 强杀或 NativeLoader Error，也仅终止 :transcoder 子进程，主应用永不闪退。
 */
public class WallpaperTranscodeService extends Service {
    public static final int MSG_START = 1;
    public static final int MSG_CANCEL = 2;
    public static final int MSG_PROGRESS = 10;
    public static final int MSG_DONE = 11;
    public static final int MSG_ERROR = 12;
    public static final int MSG_CANCELLED = 13;

    public static final String EXTRA_TASK_ID = "taskId";
    public static final String EXTRA_INPUT_PATH = "inputPath";
    public static final String EXTRA_OUTPUT_TMP_PATH = "outputTmpPath";
    public static final String EXTRA_WIDTH = "width";
    public static final String EXTRA_HEIGHT = "height";
    public static final String EXTRA_ROTATION = "rotation";
    public static final String EXTRA_FPS = "fps";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_PHASE = "phase";
    public static final String EXTRA_PERCENT = "percent";
    public static final String EXTRA_MESSAGE = "message";
    public static final String EXTRA_ENGINE = "engine";
    public static final String EXTRA_FORCE_FFMPEG = "forceFfmpeg";
    public static final String EXTRA_TARGET_FORMAT = "targetFormat";

    private Media3Transcoder media3Transcoder;
    private VideoTranscoder ffmpegTranscoder;
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-tx-worker");
        t.setDaemon(true);
        return t;
    });
    private Messenger incomingMessenger;

    @Override
    public void onCreate() {
        super.onCreate();
        media3Transcoder = new Media3Transcoder(this);
        ffmpegTranscoder = new VideoTranscoder(this);
        incomingMessenger = new Messenger(new Handler(Looper.getMainLooper()) {
            @Override
            public void handleMessage(@NonNull Message msg) {
                if (msg.what == MSG_START) {
                    final Messenger reply = msg.replyTo;
                    final Bundle data = msg.getData();
                    if (data != null) {
                        executor.execute(() -> runTask(data, reply));
                    }
                } else if (msg.what == MSG_CANCEL) {
                    cancelAll();
                } else {
                    super.handleMessage(msg);
                }
            }
        });
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return incomingMessenger.getBinder();
    }

    private void cancelAll() {
        cancelled.set(true);
        try {
            if (media3Transcoder != null) media3Transcoder.cancelActive();
        } catch (Throwable ignored) {
            // ignore
        }
        try {
            if (ffmpegTranscoder != null) ffmpegTranscoder.cancelActive();
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void runTask(Bundle data, Messenger reply) {
        String taskId = data.getString(EXTRA_TASK_ID, "");
        String inputPath = data.getString(EXTRA_INPUT_PATH, "");
        String outputTmpPath = data.getString(EXTRA_OUTPUT_TMP_PATH, "");
        int width = data.getInt(EXTRA_WIDTH, 0);
        int height = data.getInt(EXTRA_HEIGHT, 0);
        int rotation = data.getInt(EXTRA_ROTATION, 0);
        float fps = data.getFloat(EXTRA_FPS, 0f);
        long durationMs = data.getLong(EXTRA_DURATION_MS, 0L);
        boolean forceFfmpeg = data.getBoolean(EXTRA_FORCE_FFMPEG, false);
        String rawFormat = data.getString(EXTRA_TARGET_FORMAT, "mp4");
        String targetFormat = "webm".equalsIgnoreCase(rawFormat) ? "webm" : "mp4";

        cancelled.set(false);
        File inputFile = new File(inputPath);
        File tmpOutFile = new File(outputTmpPath);

        if (!inputFile.exists() || inputFile.length() < 256) {
            sendReply(reply, MSG_ERROR, taskId, "error", 0, "临时源视频不存在或为空", "");
            return;
        }

        VideoTranscoder.ProgressListener listener =
            (phase, percent, message) -> sendReply(reply, MSG_PROGRESS, taskId, phase, percent, message, "");

        try {
            if (forceFfmpeg || "webm".equals(targetFormat)) {
                NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                sendReply(
                    reply, MSG_PROGRESS, taskId, "transcoding", 22,
                    "webm".equals(targetFormat)
                        ? "正在使用独立进程 FFmpeg 转为 WebM (VP8)…"
                        : "正在跳过硬件引擎，强制 FFmpeg 重转为 H.264 Main@4.0…",
                    ""
                );
                VideoTranscoder.TranscodeResult directRes = ffmpegTranscoder.transcodeFileToFile(
                    inputFile, durationMs, tmpOutFile, targetFormat, listener
                );
                if (cancelled.get() || directRes.cancelled) {
                    NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                    sendReply(reply, MSG_CANCELLED, taskId, "cancelled", 0, "已取消转码", "");
                    return;
                }
                if (directRes.success) {
                    sendReply(reply, MSG_DONE, taskId, "finalizing", 98, "FFmpeg 转码完成，正在保存…", directRes.engine);
                    return;
                }
                NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                sendReply(reply, MSG_ERROR, taskId, "error", 0, shorten(directRes.errorMessage, 220), "");
                return;
            }

            // 一级：Media3 Transformer 硬件转码（零 FFmpeg 崩溃风险）
            VideoTranscoder.TranscodeResult m3Res = media3Transcoder.transcodeFileToFile(
                inputFile, width, height, rotation, fps, tmpOutFile, listener
            );
            if (cancelled.get() || m3Res.cancelled) {
                NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                sendReply(reply, MSG_CANCELLED, taskId, "cancelled", 0, "已取消转码", "");
                return;
            }
            if (m3Res.success) {
                sendReply(reply, MSG_DONE, taskId, "finalizing", 98, "硬件转码完成，正在保存…", "media3");
                return;
            }

            // 二级：降级至独立进程内置 FFmpeg 软解转码（仅此处按需加载 libffmpegkit.so）
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            sendReply(reply, MSG_PROGRESS, taskId, "transcoding", 22, "硬件引擎不支持该格式，切换 FFmpeg 软解兜底…", "");

            VideoTranscoder.TranscodeResult ffRes = ffmpegTranscoder.transcodeFileToFile(
                inputFile, durationMs, tmpOutFile, "mp4", listener
            );
            if (cancelled.get() || ffRes.cancelled) {
                NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                sendReply(reply, MSG_CANCELLED, taskId, "cancelled", 0, "已取消转码", "");
                return;
            }
            if (ffRes.success) {
                sendReply(reply, MSG_DONE, taskId, "finalizing", 98, "FFmpeg 转码完成，正在保存…", ffRes.engine);
                return;
            }

            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            String combined = "硬件与软解均失败（" + shorten(m3Res.errorMessage, 90) + "；" + shorten(ffRes.errorMessage, 140) + "）";
            sendReply(reply, MSG_ERROR, taskId, "error", 0, combined, "");
        } catch (Throwable t) {
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            String msg = t.getMessage() != null && !t.getMessage().isEmpty()
                ? t.getMessage()
                : t.getClass().getSimpleName();
            sendReply(reply, MSG_ERROR, taskId, "error", 0, "转码子进程异常（" + t.getClass().getSimpleName() + "）：" + shorten(msg, 160), "");
        }
    }

    private static String shorten(String raw, int maxLen) {
        if (raw == null) return "";
        String clean = raw.trim().replace('\n', ' ');
        return clean.length() <= maxLen ? clean : clean.substring(0, maxLen);
    }

    private void sendReply(
        Messenger reply,
        int what,
        String taskId,
        String phase,
        int percent,
        String message,
        String engine
    ) {
        if (reply == null) return;
        try {
            Message msg = Message.obtain(null, what);
            Bundle b = new Bundle();
            b.putString(EXTRA_TASK_ID, taskId);
            b.putString(EXTRA_PHASE, phase);
            b.putInt(EXTRA_PERCENT, percent);
            b.putString(EXTRA_MESSAGE, message);
            b.putString(EXTRA_ENGINE, engine);
            msg.setData(b);
            reply.send(msg);
        } catch (Throwable ignored) {
            // 主进程已断开时安全忽略
        }
    }

    @Override
    public void onDestroy() {
        cancelAll();
        executor.shutdownNow();
        super.onDestroy();
    }
}
