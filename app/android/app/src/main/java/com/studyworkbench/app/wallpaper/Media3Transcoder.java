package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;

import androidx.annotation.OptIn;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.effect.FrameDropEffect;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 一级原生硬件转码引擎（AndroidX Media3 Transformer，仅在 :transcoder 独立进程内运行）：
 * - 优先使用设备 MediaCodec 硬件编解码，零 FFmpeg 原生崩溃风险、低内存且速度快；
 * - 自动移除音轨、HDR->SDR 色调映射、等比限制长边 <=1920 偶数分辨率、>30.5fps 降至 30fps；
 * - 输出后经 VideoCompatProbe 二次复核，不合规或失败则由服务无缝降级至 FFmpeg 软解兜底。
 */
@OptIn(markerClass = UnstableApi.class)
public final class Media3Transcoder {
    private static final int MAX_DIM = 1920;
    private static final long POLL_INTERVAL_MS = 250L;

    private final Context appContext;
    private final AtomicBoolean cancelFlag = new AtomicBoolean(false);
    private final AtomicReference<Transformer> activeTransformer = new AtomicReference<>(null);
    private final AtomicReference<Handler> activeHandler = new AtomicReference<>(null);
    private final AtomicReference<File> activeTmpOut = new AtomicReference<>(null);

    public Media3Transcoder(Context context) {
        this.appContext = context.getApplicationContext();
    }

    public void cancelActive() {
        cancelFlag.set(true);
        Handler h = activeHandler.get();
        Transformer t = activeTransformer.getAndSet(null);
        if (t != null && h != null) {
            try {
                h.post(() -> {
                    try {
                        t.cancel();
                    } catch (Throwable ignored) {
                        // ignore
                    }
                });
            } catch (Throwable ignored) {
                // ignore
            }
        }
        NativeWallpaperRepository.deleteQuietly(activeTmpOut.getAndSet(null));
    }

    public VideoTranscoder.TranscodeResult transcodeFileToFile(
        File inputFile,
        int width,
        int height,
        int rotation,
        float fps,
        File tmpOutFile,
        VideoTranscoder.ProgressListener listener
    ) {
        cancelFlag.set(false);
        activeTmpOut.set(tmpOutFile);

        HandlerThread thread = new HandlerThread("swb-media3-tx");
        thread.start();
        Looper looper = thread.getLooper();
        Handler handler = new Handler(looper);
        activeHandler.set(handler);

        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<VideoTranscoder.TranscodeResult> resultRef = new AtomicReference<>(null);
        ProgressHolder holder = new ProgressHolder();

        Runnable[] pollHolder = new Runnable[1];
        pollHolder[0] = () -> {
            if (cancelFlag.get() || resultRef.get() != null) return;
            Transformer t = activeTransformer.get();
            if (t == null) return;
            try {
                int state = t.getProgress(holder);
                if (state == Transformer.PROGRESS_STATE_AVAILABLE && listener != null) {
                    int pct = 20 + (int) Math.round(Math.min(100, Math.max(0, holder.progress)) * 0.72);
                    listener.onProgress("transcoding", Math.min(92, pct), "正在硬件引擎加速转码（" + pct + "%）…");
                }
            } catch (Throwable ignored) {
                // ignore
            }
            if (!cancelFlag.get() && resultRef.get() == null) {
                handler.postDelayed(pollHolder[0], POLL_INTERVAL_MS);
            }
        };

        try {
            if (listener != null) {
                listener.onProgress("transcoding", 20, "正在启动硬件转码引擎（Media3）…");
            }

            List<Effect> videoEffects = new ArrayList<>();
            int displayW = (rotation == 90 || rotation == 270) ? height : width;
            int displayH = (rotation == 90 || rotation == 270) ? width : height;
            if (displayW > 0 && displayH > 0) {
                int longest = Math.max(displayW, displayH);
                if (longest > MAX_DIM || (displayW % 2 != 0) || (displayH % 2 != 0)) {
                    float scale = longest > MAX_DIM ? ((float) MAX_DIM / (float) longest) : 1f;
                    int tw = Math.max(2, (Math.round(displayW * scale) / 2) * 2);
                    int th = Math.max(2, (Math.round(displayH * scale) / 2) * 2);
                    videoEffects.add(Presentation.createForWidthAndHeight(tw, th, Presentation.LAYOUT_SCALE_TO_FIT));
                }
            }
            if (fps > 30.5f) {
                videoEffects.add(FrameDropEffect.createDefaultFrameDropEffect(30f));
            }

            MediaItem mediaItem = MediaItem.fromUri(Uri.fromFile(inputFile));
            EditedMediaItem editedItem = new EditedMediaItem.Builder(mediaItem)
                .setRemoveAudio(true)
                .setEffects(new Effects(Collections.emptyList(), videoEffects))
                .build();
            Composition composition = new Composition.Builder(new EditedMediaItemSequence(editedItem))
                .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                .build();

            Transformer.Listener txListener = new Transformer.Listener() {
                @Override
                public void onCompleted(Composition comp, ExportResult exportResult) {
                    activeTransformer.set(null);
                    handler.removeCallbacks(pollHolder[0]);
                    if (cancelFlag.get()) {
                        NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                        resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.cancelled());
                    } else if (tmpOutFile.exists() && tmpOutFile.length() > 256) {
                        VideoCompatProbe.ProbeResult check = VideoCompatProbe.probeFile(tmpOutFile, "out.mp4");
                        if (check.compatible) {
                            resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.ok("media3"));
                        } else {
                            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                            resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.fail("硬件转码输出未通过兼容性校验：" + check.reason));
                        }
                    } else {
                        NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                        resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.fail("硬件转码输出文件为空"));
                    }
                    latch.countDown();
                }

                @Override
                public void onError(Composition comp, ExportResult exportResult, ExportException exportException) {
                    activeTransformer.set(null);
                    handler.removeCallbacks(pollHolder[0]);
                    NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                    if (cancelFlag.get()) {
                        resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.cancelled());
                    } else {
                        String msg = exportException != null && exportException.getMessage() != null
                            ? exportException.getMessage()
                            : "Media3 硬件转码失败";
                        resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.fail("Media3: " + msg));
                    }
                    latch.countDown();
                }
            };

            handler.post(() -> {
                if (cancelFlag.get()) {
                    resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.cancelled());
                    latch.countDown();
                    return;
                }
                try {
                    NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                    Transformer transformer = new Transformer.Builder(appContext)
                        .setVideoMimeType(MimeTypes.VIDEO_H264)
                        .setLooper(looper)
                        .addListener(txListener)
                        .build();
                    activeTransformer.set(transformer);
                    transformer.start(composition, tmpOutFile.getAbsolutePath());
                    handler.postDelayed(pollHolder[0], POLL_INTERVAL_MS);
                } catch (Throwable t) {
                    activeTransformer.set(null);
                    NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                    resultRef.compareAndSet(null, VideoTranscoder.TranscodeResult.fail("Media3 启动异常：" + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName())));
                    latch.countDown();
                }
            });

            latch.await();
            VideoTranscoder.TranscodeResult res = resultRef.get();
            if (res == null) {
                return cancelFlag.get()
                    ? VideoTranscoder.TranscodeResult.cancelled()
                    : VideoTranscoder.TranscodeResult.fail("Media3 未知状态结束");
            }
            return res;
        } catch (InterruptedException e) {
            cancelActive();
            Thread.currentThread().interrupt();
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return VideoTranscoder.TranscodeResult.cancelled();
        } catch (Throwable t) {
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return VideoTranscoder.TranscodeResult.fail("Media3 异常：" + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName()));
        } finally {
            handler.removeCallbacksAndMessages(null);
            activeHandler.set(null);
            activeTransformer.set(null);
            activeTmpOut.set(null);
            try {
                thread.quitSafely();
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }
}
