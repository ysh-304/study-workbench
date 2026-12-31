package com.studyworkbench.app.wallpaper;

import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 同源媒体拦截器请求计数、内核自检摘要与最近 24 条请求诊断环形日志。
 */
final class MediaStreamDiagnostics {
    private static final int MAX_DIAG_LOGS = 24;

    private final AtomicLong totalMediaRequests = new AtomicLong(0L);
    private final AtomicLong totalThumbRequests = new AtomicLong(0L);
    private final AtomicLong errorResponses = new AtomicLong(0L);
    private final ArrayDeque<String> recentLogs = new ArrayDeque<>(MAX_DIAG_LOGS);
    private volatile boolean selftestCompleted = false;
    private volatile String selftestSummary = "尚未执行自检（默认 0-offset 模式）";

    void incrementMedia() {
        totalMediaRequests.incrementAndGet();
    }

    void incrementThumb() {
        totalThumbRequests.incrementAndGet();
    }

    boolean isSelftestCompleted() {
        return selftestCompleted;
    }

    String getSelftestSummary() {
        return selftestSummary;
    }

    void recordSelftestOutcome(
        boolean preSeek,
        String verdict,
        String rawText,
        int httpStatus,
        long elapsedMs
    ) {
        selftestCompleted = true;
        String safeVerdict = (verdict != null && !verdict.trim().isEmpty()) ? verdict.trim() : "inconclusive";
        String safeRaw = rawText != null
            ? rawText.replace("\r", "\\r").replace("\n", "\\n")
            : "";
        if (safeRaw.length() > 24) {
            safeRaw = safeRaw.substring(0, 24);
        }
        String prefix = "auto-skip".equals(safeVerdict)
            ? "PASS"
            : ("no-auto-skip".equals(safeVerdict) ? "SWITCHED" : "FALLBACK");
        String modeLabel = preSeek ? "已切换 pre-seek 模式" : "保持 0-offset 模式";
        selftestSummary = prefix
            + " | verdict=" + safeVerdict
            + " | HTTP " + httpStatus
            + " Range=4-7 -> \"" + safeRaw + "\""
            + " (" + Math.max(0L, elapsedMs) + "ms)"
            + " -> " + modeLabel;
    }

    void recordLog(
        String kind,
        String id,
        String method,
        String rangeHeader,
        int statusCode,
        String mimeType,
        long contentLength,
        String sourceKind,
        String note
    ) {
        if (statusCode >= 400) {
            errorResponses.incrementAndGet();
        }
        String ts = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
        String shortId = id != null && id.length() > 14 ? id.substring(0, 14) + "…" : id;
        String line = ts + " " + method + " /" + kind + "/" + shortId
            + " [" + sourceKind + "]"
            + (rangeHeader != null && !rangeHeader.isEmpty() ? " Range=" + rangeHeader : "")
            + " -> " + statusCode
            + " " + (mimeType != null ? mimeType : "-")
            + " len=" + contentLength
            + (note != null && !note.isEmpty() && !"ok".equals(note) ? " (" + note + ")" : "");
        synchronized (recentLogs) {
            if (recentLogs.size() >= MAX_DIAG_LOGS) {
                recentLogs.removeFirst();
            }
            recentLogs.addLast(line);
        }
    }

    String formatSummary(boolean preSeekMode, int folderCount, int overrideCount, int nativeCount) {
        StringBuilder sb = new StringBuilder();
        sb.append("拦截模式: 同源 HTTPS 进程内拦截 (https://localhost/__swb_media__/)\n");
        sb.append("Range 模式: ")
            .append(preSeekMode ? "pre-seek（服务端预定位）" : "0-offset（WebView 自动 skip）")
            .append('\n');
        sb.append("内核自检: ").append(selftestSummary).append('\n');
        sb.append("已注册资源: folder=").append(folderCount)
            .append(", overrides=").append(overrideCount)
            .append(", native=").append(nativeCount).append('\n');
        sb.append("累计请求: media=").append(totalMediaRequests.get())
            .append(", thumb=").append(totalThumbRequests.get())
            .append(", errors=").append(errorResponses.get()).append('\n');
        synchronized (recentLogs) {
            if (recentLogs.isEmpty()) {
                sb.append("（尚未收到任何 /__swb_media__/ 请求）\n");
            } else {
                for (String line : recentLogs) {
                    sb.append("- ").append(line).append('\n');
                }
            }
        }
        return sb.toString();
    }
}
