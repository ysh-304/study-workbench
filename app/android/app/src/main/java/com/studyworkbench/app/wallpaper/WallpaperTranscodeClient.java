package com.studyworkbench.app.wallpaper;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;

import androidx.annotation.NonNull;

import com.studyworkbench.app.CrashDiagnostics;

import java.io.File;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 主进程侧 IPC 转码客户端：
 * - 通过 bindService + Messenger 调用 :transcoder 独立进程；
 * - 严密监听 onServiceDisconnected / onBindingDied / onNullBinding / RemoteException 与 10 分钟超时，
 *   确保子进程即使遭遇 SIGSEGV / SIGABRT / lmkd 强杀，主进程也绝不闪退并立即回传真实诊断摘要。
 */
public final class WallpaperTranscodeClient {
    private static final long BIND_TIMEOUT_MS = 8_000L;
    private static final long TASK_TIMEOUT_MS = 10L * 60L * 1000L;

    private final Context appContext;
    private final HandlerThread ipcThread;
    private final Handler ipcHandler;
    private final AtomicReference<Messenger> activeService = new AtomicReference<>(null);
    private final AtomicReference<CountDownLatch> activeLatch = new AtomicReference<>(null);
    private final AtomicReference<VideoTranscoder.TranscodeResult> activeResult = new AtomicReference<>(null);
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final Object bindLock = new Object();
    private ServiceConnection currentConnection = null;

    public WallpaperTranscodeClient(Context context) {
        this.appContext = context.getApplicationContext();
        this.ipcThread = new HandlerThread("swb-tx-ipc");
        this.ipcThread.start();
        this.ipcHandler = new Handler(ipcThread.getLooper());
    }

    public VideoTranscoder.TranscodeResult transcodeFile(
        String taskId,
        File inputFile,
        File tmpOutFile,
        VideoCompatProbe.ProbeResult probe,
        VideoTranscoder.ProgressListener listener
    ) {
        return transcodeFile(taskId, inputFile, tmpOutFile, probe, false, "mp4", listener);
    }

    public VideoTranscoder.TranscodeResult transcodeFile(
        String taskId,
        File inputFile,
        File tmpOutFile,
        VideoCompatProbe.ProbeResult probe,
        boolean forceFfmpeg,
        String targetFormat,
        VideoTranscoder.ProgressListener listener
    ) {
        cancelActive();
        cancelled.set(false);
        activeResult.set(null);

        CountDownLatch bindLatch = new CountDownLatch(1);
        CountDownLatch doneLatch = new CountDownLatch(1);
        activeLatch.set(doneLatch);
        AtomicReference<Messenger> serviceRef = new AtomicReference<>(null);
        AtomicBoolean diedDuringTask = new AtomicBoolean(false);

        Messenger replyMessenger = new Messenger(new Handler(ipcThread.getLooper()) {
            @Override
            public void handleMessage(@NonNull Message msg) {
                Bundle b = msg.getData();
                if (b == null) return;
                String msgTaskId = b.getString(WallpaperTranscodeService.EXTRA_TASK_ID, "");
                if (!taskId.equals(msgTaskId)) return;

                String phase = b.getString(WallpaperTranscodeService.EXTRA_PHASE, "transcoding");
                int percent = b.getInt(WallpaperTranscodeService.EXTRA_PERCENT, 0);
                String message = b.getString(WallpaperTranscodeService.EXTRA_MESSAGE, "");
                String engine = b.getString(WallpaperTranscodeService.EXTRA_ENGINE, "");

                switch (msg.what) {
                    case WallpaperTranscodeService.MSG_PROGRESS:
                        if (listener != null && !cancelled.get()) {
                            listener.onProgress(phase, percent, message);
                        }
                        break;
                    case WallpaperTranscodeService.MSG_DONE:
                        activeResult.compareAndSet(null, VideoTranscoder.TranscodeResult.ok(engine));
                        doneLatch.countDown();
                        break;
                    case WallpaperTranscodeService.MSG_CANCELLED:
                        activeResult.compareAndSet(null, VideoTranscoder.TranscodeResult.cancelled());
                        doneLatch.countDown();
                        break;
                    case WallpaperTranscodeService.MSG_ERROR:
                        activeResult.compareAndSet(null, VideoTranscoder.TranscodeResult.fail(message));
                        doneLatch.countDown();
                        break;
                    default:
                        break;
                }
            }
        });

        ServiceConnection conn = new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName name, IBinder service) {
                Messenger m = new Messenger(service);
                serviceRef.set(m);
                activeService.set(m);
                bindLatch.countDown();
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {
                activeService.set(null);
                diedDuringTask.set(true);
                bindLatch.countDown();
                doneLatch.countDown();
            }

            @Override
            public void onBindingDied(ComponentName name) {
                activeService.set(null);
                diedDuringTask.set(true);
                bindLatch.countDown();
                doneLatch.countDown();
            }

            @Override
            public void onNullBinding(ComponentName name) {
                activeService.set(null);
                diedDuringTask.set(true);
                bindLatch.countDown();
                doneLatch.countDown();
            }
        };

        try {
            synchronized (bindLock) {
                currentConnection = conn;
            }
            Intent intent = new Intent(appContext, WallpaperTranscodeService.class);
            boolean bound = appContext.bindService(intent, conn, Context.BIND_AUTO_CREATE);
            if (!bound) {
                return VideoTranscoder.TranscodeResult.fail("无法启动独立转码子进程");
            }

            if (!bindLatch.await(BIND_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                return VideoTranscoder.TranscodeResult.fail("连接独立转码子进程超时");
            }
            if (cancelled.get()) {
                return VideoTranscoder.TranscodeResult.cancelled();
            }
            Messenger svc = serviceRef.get();
            if (svc == null) {
                String summary = CrashDiagnostics.collectRecentTranscoderExitSummary(appContext);
                return VideoTranscoder.TranscodeResult.fail(summary);
            }

            Message startMsg = Message.obtain(null, WallpaperTranscodeService.MSG_START);
            startMsg.replyTo = replyMessenger;
            Bundle args = new Bundle();
            args.putString(WallpaperTranscodeService.EXTRA_TASK_ID, taskId);
            args.putString(WallpaperTranscodeService.EXTRA_INPUT_PATH, inputFile.getAbsolutePath());
            args.putString(WallpaperTranscodeService.EXTRA_OUTPUT_TMP_PATH, tmpOutFile.getAbsolutePath());
            args.putInt(WallpaperTranscodeService.EXTRA_WIDTH, probe != null ? probe.width : 0);
            args.putInt(WallpaperTranscodeService.EXTRA_HEIGHT, probe != null ? probe.height : 0);
            args.putInt(WallpaperTranscodeService.EXTRA_ROTATION, probe != null ? probe.rotation : 0);
            args.putFloat(WallpaperTranscodeService.EXTRA_FPS, probe != null ? probe.frameRate : 0f);
            args.putLong(WallpaperTranscodeService.EXTRA_DURATION_MS, probe != null ? probe.durationMs : 0L);
            args.putBoolean(WallpaperTranscodeService.EXTRA_FORCE_FFMPEG, forceFfmpeg);
            args.putString(WallpaperTranscodeService.EXTRA_TARGET_FORMAT, "webm".equalsIgnoreCase(targetFormat) ? "webm" : "mp4");
            startMsg.setData(args);
            svc.send(startMsg);

            boolean finished = doneLatch.await(TASK_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            if (cancelled.get()) {
                NativeWallpaperRepository.deleteQuietly(tmpOutFile);
                return VideoTranscoder.TranscodeResult.cancelled();
            }
            VideoTranscoder.TranscodeResult res = activeResult.get();
            if (res != null) {
                return res;
            }
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            if (!finished) {
                return VideoTranscoder.TranscodeResult.fail("视频转码超时（超过 10 分钟），已自动中止");
            }
            if (diedDuringTask.get()) {
                return VideoTranscoder.TranscodeResult.fail(CrashDiagnostics.collectRecentTranscoderExitSummary(appContext));
            }
            return VideoTranscoder.TranscodeResult.fail("转码子进程意外退出（主应用未受影响）");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            return VideoTranscoder.TranscodeResult.cancelled();
        } catch (Throwable t) {
            NativeWallpaperRepository.deleteQuietly(tmpOutFile);
            if (diedDuringTask.get()) {
                return VideoTranscoder.TranscodeResult.fail(CrashDiagnostics.collectRecentTranscoderExitSummary(appContext));
            }
            String msg = t.getMessage() != null && !t.getMessage().isEmpty()
                ? t.getMessage()
                : t.getClass().getSimpleName();
            return VideoTranscoder.TranscodeResult.fail("转码通信失败：" + msg);
        } finally {
            activeService.set(null);
            activeLatch.set(null);
            unbindQuietly(conn);
        }
    }

    public void cancelActive() {
        cancelled.set(true);
        Messenger svc = activeService.get();
        if (svc != null) {
            try {
                svc.send(Message.obtain(null, WallpaperTranscodeService.MSG_CANCEL));
            } catch (Throwable ignored) {
                // ignore
            }
        }
        activeResult.compareAndSet(null, VideoTranscoder.TranscodeResult.cancelled());
        CountDownLatch latch = activeLatch.get();
        if (latch != null) latch.countDown();
    }

    private void unbindQuietly(ServiceConnection conn) {
        synchronized (bindLock) {
            if (currentConnection == conn) {
                currentConnection = null;
            }
        }
        try {
            appContext.unbindService(conn);
        } catch (Throwable ignored) {
            // ignore
        }
    }

    public void shutdown() {
        cancelActive();
        ServiceConnection leftover;
        synchronized (bindLock) {
            leftover = currentConnection;
            currentConnection = null;
        }
        if (leftover != null) {
            try {
                appContext.unbindService(leftover);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        try {
            ipcHandler.removeCallbacksAndMessages(null);
            ipcThread.quitSafely();
        } catch (Throwable ignored) {
            // ignore
        }
    }
}
