package com.studyworkbench.app;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import com.studyworkbench.app.wallpaper.LocalMediaStreamServer;
import com.studyworkbench.app.wallpaper.TranscodeCircuitBreaker;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 内置真机闪退与异常退出诊断采集器（零第三方依赖）：
 * - 注册全局 UncaughtExceptionHandler，按进程名分别写入 filesDir/last_crash.txt 或 last_transcoder_crash.txt 后委托原 handler；
 * - Android 11+ (API 30+) 读取 ActivityManager.getHistoricalProcessExitReasons 精准识别 CRASH / CRASH_NATIVE / LOW_MEMORY / ANR 与信号量；
 * - 全链路捕获 Throwable，确保诊断器本身永不引发崩溃。
 */
public final class CrashDiagnostics {
    public static final String FILE_MAIN_CRASH = "last_crash.txt";
    public static final String FILE_TRANSCODER_CRASH = "last_transcoder_crash.txt";
    private static final int MAX_CRASH_BYTES = 32 * 1024;
    private static final int MAX_TRACE_BYTES = 2 * 1024;
    private static final AtomicBoolean INSTALLED = new AtomicBoolean(false);

    private CrashDiagnostics() {}

    public static final class DiagnosticsReport {
        public final boolean hasRecords;
        public final String summary;
        public final String reportText;
        public final long generatedAt;

        public DiagnosticsReport(boolean hasRecords, String summary, String reportText, long generatedAt) {
            this.hasRecords = hasRecords;
            this.summary = summary;
            this.reportText = reportText;
            this.generatedAt = generatedAt;
        }
    }

    public static void installGlobalHandler(Context context) {
        if (context == null || !INSTALLED.compareAndSet(false, true)) return;
        final Context appCtx = context.getApplicationContext();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                writeCrashFile(appCtx, thread, throwable);
            } catch (Throwable ignored) {
                // 诊断写入失败绝不阻断原异常处理
            } finally {
                if (previous != null) {
                    previous.uncaughtException(thread, throwable);
                }
            }
        });
    }

    public static String currentProcessName() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                String p = Application.getProcessName();
                if (p != null && !p.isEmpty()) return p;
            }
        } catch (Throwable ignored) {
            // fallback to proc
        }
        try (FileInputStream fis = new FileInputStream("/proc/self/cmdline")) {
            byte[] buf = new byte[256];
            int n = fis.read(buf);
            if (n > 0) {
                int end = 0;
                while (end < n && buf[end] != 0) end++;
                String s = new String(buf, 0, end, StandardCharsets.UTF_8).trim();
                if (!s.isEmpty()) return s;
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return "unknown";
    }

    private static boolean isTranscoderProcess(String processName) {
        return processName != null && processName.endsWith(":transcoder");
    }

    private static void writeCrashFile(Context ctx, Thread thread, Throwable throwable) {
        String procName = currentProcessName();
        String fileName = isTranscoderProcess(procName) ? FILE_TRANSCODER_CRASH : FILE_MAIN_CRASH;
        File outFile = new File(ctx.getFilesDir(), fileName);

        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        pw.println("时间: " + formatTime(System.currentTimeMillis()));
        pw.println("进程: " + procName);
        pw.println("线程: " + (thread != null ? thread.getName() : "unknown"));
        pw.println("版本: " + readVersionLabel(ctx));
        pw.println("设备: " + Build.MANUFACTURER + " " + Build.MODEL + " (Android " + Build.VERSION.RELEASE + " / SDK " + Build.VERSION.SDK_INT + ")");
        pw.println("ABI: " + Arrays.toString(Build.SUPPORTED_ABIS));
        pw.println("--- 异常堆栈 ---");
        if (throwable != null) {
            throwable.printStackTrace(pw);
        } else {
            pw.println("(null throwable)");
        }
        pw.flush();

        byte[] bytes = sw.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_CRASH_BYTES) {
            bytes = Arrays.copyOf(bytes, MAX_CRASH_BYTES);
        }
        File tmp = new File(ctx.getFilesDir(), fileName + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(bytes);
            fos.getFD().sync();
        } catch (Throwable ignored) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return;
        }
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
        if (!tmp.renameTo(outFile)) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    /** 转码子进程中断时提取最近 60 秒内的真实退出原因与信号量 */
    public static String collectRecentTranscoderExitSummary(Context ctx) {
        long now = System.currentTimeMillis();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    List<ApplicationExitInfo> list = am.getHistoricalProcessExitReasons(ctx.getPackageName(), 0, 8);
                    for (ApplicationExitInfo info : list) {
                        String pname = info.getProcessName();
                        if (pname != null && pname.endsWith(":transcoder") && (now - info.getTimestamp() <= 60_000L)) {
                            String reason = formatExitReason(info.getReason());
                            String detail = formatExitStatus(info.getReason(), info.getStatus());
                            String rss = info.getRss() > 0 ? String.format(Locale.US, "，RSS %.1f MB", info.getRss() / 1024.0) : "";
                            String desc = info.getDescription();
                            String descPart = (desc != null && !desc.trim().isEmpty()) ? ("，" + desc.trim()) : "";
                            return "转码子进程异常退出：" + reason + detail + rss + descPart + "（主应用未受影响）";
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // fallback to crash file
        }
        try {
            File txFile = new File(ctx.getFilesDir(), FILE_TRANSCODER_CRASH);
            if (txFile.exists() && (now - txFile.lastModified() <= 60_000L)) {
                String raw = readTextFile(txFile, 2048);
                int idx = raw.indexOf("--- 异常堆栈 ---");
                String snippet = idx >= 0 ? raw.substring(idx + 12).trim() : raw.trim();
                int nl = snippet.indexOf('\n');
                if (nl > 0) snippet = snippet.substring(0, nl).trim();
                if (snippet.length() > 120) snippet = snippet.substring(0, 120);
                if (!snippet.isEmpty()) {
                    return "转码子进程异常中断：" + snippet + "（主应用未受影响）";
                }
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return "转码子进程意外中断（主应用未受影响）";
    }

    public static DiagnosticsReport collectFullDiagnostics(Context ctx, TranscodeCircuitBreaker breaker) {
        long now = System.currentTimeMillis();
        StringBuilder sb = new StringBuilder();
        boolean hasRecords = false;
        int exitAbnormalCount = 0;

        sb.append("=== 学习工作台 异常与崩溃诊断 ===\n");
        sb.append("生成时间: ").append(formatTime(now)).append('\n');
        sb.append("应用版本: ").append(readVersionLabel(ctx)).append('\n');
        sb.append("设备信息: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
            .append(" / Android ").append(Build.VERSION.RELEASE)
            .append(" (SDK ").append(Build.VERSION.SDK_INT).append(")\n");
        sb.append("支持 ABI: ").append(Arrays.toString(Build.SUPPORTED_ABIS)).append('\n');
        try {
            long cacheMb = ctx.getCacheDir().getUsableSpace() / (1024L * 1024L);
            long filesMb = ctx.getFilesDir().getUsableSpace() / (1024L * 1024L);
            sb.append("可用空间: cache=").append(cacheMb).append(" MB, files=").append(filesMb).append(" MB\n");
        } catch (Throwable ignored) {
            // ignore
        }

        // 1. 熔断器失败记录
        sb.append("\n[1] 转码熔断与失败记录\n");
        try {
            List<TranscodeCircuitBreaker.FailedRecord> failed = breaker != null ? breaker.listFailedRecords() : java.util.Collections.emptyList();
            if (failed.isEmpty()) {
                sb.append("（无熔断记录）\n");
            } else {
                hasRecords = true;
                for (TranscodeCircuitBreaker.FailedRecord r : failed) {
                    sb.append("- ").append(formatTime(r.failedAt))
                        .append(" | ID=").append(r.id)
                        .append(" | ").append(r.title)
                        .append(" | 原因: ").append(r.reason)
                        .append('\n');
                }
            }
        } catch (Throwable t) {
            sb.append("读取熔断记录失败: ").append(t.getMessage()).append('\n');
        }

        // 2. Android 11+ 历史进程退出原因（主进程 + :transcoder）
        sb.append("\n[2] 历史进程退出原因（ApplicationExitInfo）\n");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
                List<ApplicationExitInfo> list = am != null
                    ? am.getHistoricalProcessExitReasons(ctx.getPackageName(), 0, 8)
                    : java.util.Collections.emptyList();
                if (list.isEmpty()) {
                    sb.append("（系统暂无记录）\n");
                } else {
                    for (ApplicationExitInfo info : list) {
                        int reason = info.getReason();
                        boolean abnormal = reason == ApplicationExitInfo.REASON_CRASH
                            || reason == ApplicationExitInfo.REASON_CRASH_NATIVE
                            || reason == ApplicationExitInfo.REASON_LOW_MEMORY
                            || reason == ApplicationExitInfo.REASON_ANR
                            || reason == ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE
                            || reason == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE;
                        if (abnormal) {
                            hasRecords = true;
                            exitAbnormalCount++;
                        }
                        sb.append("- ").append(formatTime(info.getTimestamp()))
                            .append(" | 进程=").append(info.getProcessName())
                            .append(" | 原因=").append(formatExitReason(reason))
                            .append(formatExitStatus(reason, info.getStatus()))
                            .append(String.format(Locale.US, " | PSS=%.1fMB RSS=%.1fMB", info.getPss() / 1024.0, info.getRss() / 1024.0));
                        String desc = info.getDescription();
                        if (desc != null && !desc.trim().isEmpty()) {
                            sb.append(" | 描述=").append(desc.trim());
                        }
                        sb.append('\n');
                        if (abnormal) {
                            String trace = readTraceSnippet(info);
                            if (!trace.isEmpty()) {
                                sb.append("  Trace 摘要:\n").append(trace).append('\n');
                            }
                        }
                    }
                }
            } catch (Throwable t) {
                sb.append("读取系统退出原因失败: ").append(t.getMessage()).append('\n');
            }
        } else {
            sb.append("（当前系统低于 Android 11，不支持 ApplicationExitInfo）\n");
        }

        // 3. 本地未捕获异常日志
        sb.append("\n[3] 主进程最近未捕获异常 (").append(FILE_MAIN_CRASH).append(")\n");
        String mainLog = readTextFile(new File(ctx.getFilesDir(), FILE_MAIN_CRASH), MAX_CRASH_BYTES);
        if (mainLog.isEmpty()) {
            sb.append("（无记录）\n");
        } else {
            hasRecords = true;
            sb.append(mainLog).append('\n');
        }

        sb.append("\n[4] 转码子进程最近未捕获异常 (").append(FILE_TRANSCODER_CRASH).append(")\n");
        String txLog = readTextFile(new File(ctx.getFilesDir(), FILE_TRANSCODER_CRASH), MAX_CRASH_BYTES);
        if (txLog.isEmpty()) {
            sb.append("（无记录）\n");
        } else {
            hasRecords = true;
            sb.append(txLog).append('\n');
        }

        sb.append("\n[5] 同源媒体拦截诊断 (/__swb_media__/)\n");
        try {
            sb.append(LocalMediaStreamServer.getInstance(ctx).formatDiagnosticsSummary());
        } catch (Throwable t) {
            sb.append("读取媒体拦截诊断失败: ").append(t.getMessage()).append('\n');
        }

        String summary = hasRecords
            ? "检测到异常诊断记录（异常退出 " + exitAbnormalCount + " 条" + (mainLog.isEmpty() && txLog.isEmpty() ? "" : "，含崩溃堆栈") + "）"
            : "暂未检测到异常或崩溃记录";
        return new DiagnosticsReport(hasRecords, summary, sb.toString(), now);
    }

    private static String readTraceSnippet(ApplicationExitInfo info) {
        try (InputStream is = info.getTraceInputStream()) {
            if (is == null) return "";
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[512];
            int total = 0;
            int n;
            while (total < MAX_TRACE_BYTES && (n = is.read(buf, 0, Math.min(buf.length, MAX_TRACE_BYTES - total))) != -1) {
                bos.write(buf, 0, n);
                total += n;
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8).trim();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String readTextFile(File file, int maxBytes) {
        if (file == null || !file.exists() || !file.isFile() || file.length() <= 0) return "";
        try (FileInputStream fis = new FileInputStream(file)) {
            int toRead = (int) Math.min(file.length(), maxBytes);
            ByteArrayOutputStream bos = new ByteArrayOutputStream(toRead);
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while (total < toRead && (n = fis.read(buf, 0, Math.min(buf.length, toRead - total))) != -1) {
                bos.write(buf, 0, n);
                total += n;
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8).trim();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String readVersionLabel(Context ctx) {
        try {
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            return "v" + info.versionName + " (code " + code + ")";
        } catch (Throwable ignored) {
            return "unknown";
        }
    }

    private static String formatExitReason(int reason) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "code=" + reason;
        switch (reason) {
            case ApplicationExitInfo.REASON_CRASH:
                return "REASON_CRASH (Java/Kotlin 崩溃)";
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
                return "REASON_CRASH_NATIVE (Native/FFmpeg 崩溃)";
            case ApplicationExitInfo.REASON_LOW_MEMORY:
                return "REASON_LOW_MEMORY (内存不足/lmkd 强杀)";
            case ApplicationExitInfo.REASON_ANR:
                return "REASON_ANR (无响应)";
            case ApplicationExitInfo.REASON_SIGNALED:
                return "REASON_SIGNALED (被系统信号终止)";
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
                return "REASON_INITIALIZATION_FAILURE (初始化失败)";
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                return "REASON_EXCESSIVE_RESOURCE_USAGE (资源超限)";
            case ApplicationExitInfo.REASON_USER_REQUESTED:
                return "REASON_USER_REQUESTED (用户关闭)";
            case ApplicationExitInfo.REASON_USER_STOPPED:
                return "REASON_USER_STOPPED (用户强停)";
            case ApplicationExitInfo.REASON_EXIT_SELF:
                return "REASON_EXIT_SELF (正常退出)";
            case ApplicationExitInfo.REASON_DEPENDENCY_DIED:
                return "REASON_DEPENDENCY_DIED (依赖进程终止)";
            case ApplicationExitInfo.REASON_PERMISSION_CHANGE:
                return "REASON_PERMISSION_CHANGE (权限变更)";
            default:
                return "REASON_OTHER (" + reason + ")";
        }
    }

    private static String formatExitStatus(int reason, int status) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "";
        if (reason == ApplicationExitInfo.REASON_CRASH_NATIVE || reason == ApplicationExitInfo.REASON_SIGNALED) {
            String sig;
            switch (status) {
                case 4: sig = "SIGILL(4)"; break;
                case 6: sig = "SIGABRT(6)"; break;
                case 7: sig = "SIGBUS(7)"; break;
                case 9: sig = "SIGKILL(9)"; break;
                case 11: sig = "SIGSEGV(11)"; break;
                default: sig = "signal=" + status; break;
            }
            return " [" + sig + "]";
        }
        return status != 0 ? " [status=" + status + "]" : "";
    }

    private static String formatTime(long ms) {
        return new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date(ms));
    }
}
