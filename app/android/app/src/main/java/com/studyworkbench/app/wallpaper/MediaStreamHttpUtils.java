package com.studyworkbench.app.wallpaper;

import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 同源媒体拦截器 HTTP Range 解析与响应头构造工具。
 */
final class MediaStreamHttpUtils {
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=(\\d*)-(\\d*)$");

    private MediaStreamHttpUtils() {}

    static Map<String, String> baseHeaders(
        long contentLength,
        String acceptRanges,
        String contentRange,
        String cacheControl
    ) {
        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", acceptRanges);
        h.put("X-Content-Type-Options", "nosniff");
        if (contentLength >= 0L) h.put("Content-Length", String.valueOf(contentLength));
        if (contentRange != null) h.put("Content-Range", contentRange);
        if (cacheControl != null) h.put("Cache-Control", cacheControl);
        return h;
    }

    static WebResourceResponse errorResponse(int code, String reason, String body) {
        byte[] bytes = (body != null ? body : reason).getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = baseHeaders(bytes.length, "none", null, "no-store");
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, headers, new ByteArrayInputStream(bytes));
    }

    static InputStream emptyStream() {
        return new ByteArrayInputStream(new byte[0]);
    }

    static String getHeaderIgnoreCase(Map<String, String> headers, String lowerName) {
        if (headers == null || headers.isEmpty()) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(lowerName)) return e.getValue();
        }
        return null;
    }

    static long[] parseRange(String header, long total) {
        Matcher m = RANGE_PATTERN.matcher(header.trim());
        if (!m.matches()) return null;
        String startStr = m.group(1);
        String endStr = m.group(2);
        try {
            if (startStr.isEmpty() && endStr.isEmpty()) return null;
            if (startStr.isEmpty()) {
                long suffix = Long.parseLong(endStr);
                if (suffix <= 0L) return null;
                return new long[] { Math.max(0L, total - suffix), total - 1L };
            }
            long start = Long.parseLong(startStr);
            long end = endStr.isEmpty() ? total - 1L : Math.min(Long.parseLong(endStr), total - 1L);
            if (start < 0L || start >= total || start > end) return null;
            return new long[] { start, end };
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
