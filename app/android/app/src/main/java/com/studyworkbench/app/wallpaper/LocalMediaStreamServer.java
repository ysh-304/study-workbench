package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 同源 HTTPS 进程内壁纸媒体拦截器（彻底淘汰跨协议 http://127.0.0.1 本地端口）：
 * - 拦截 https://localhost/__swb_media__/(media|thumb)/<id>?token=<sessionToken>；
 * - 严格安全边界：仅放行同源非主文档请求（!isForMainFrame()）、白名单 ID 与 128-bit 常量时间 Token；
 * - 二进制 WebResourceResponse 的 encoding 严格传 null（禁止 "UTF-8"）；
 * - 支持 HTTP 206 Partial Content（RandomAccessFile / AssetFileDescriptor 有界流，close() 时安全释放句柄）；
 * - 内置最近 24 条请求诊断环形日志供「查看异常诊断」实时呈现。
 */
public final class LocalMediaStreamServer {
    public static final String PATH_PREFIX = "/__swb_media__/";
    public static final String SELFTEST_PATH = "/__swb_media__/selftest";
    static final byte[] SELFTEST_PAYLOAD = "0123456789ABCDEF".getBytes(StandardCharsets.US_ASCII);
    private static final Pattern ROUTE_PATTERN = Pattern.compile("^/__swb_media__/(media|thumb)/([a-z0-9_]{12,32})$");
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=(\\d*)-(\\d*)$");
    private static final int MAX_DIAG_LOGS = 24;

    private static volatile LocalMediaStreamServer sInstance;

    public static LocalMediaStreamServer getInstance(Context context) {
        if (sInstance == null) {
            synchronized (LocalMediaStreamServer.class) {
                if (sInstance == null) {
                    sInstance = new LocalMediaStreamServer(context.getApplicationContext());
                }
            }
        }
        return sInstance;
    }

    static final class FileTarget {
        final File mediaFile;
        final File thumbFile; // 可为 null
        final String mimeType;
        final String mediaKind; // "video" | "image"

        FileTarget(File mediaFile, File thumbFile, String mimeType, String mediaKind) {
            this.mediaFile = mediaFile;
            this.thumbFile = thumbFile;
            this.mimeType = mimeType != null && !mimeType.isEmpty() ? mimeType : "application/octet-stream";
            this.mediaKind = mediaKind != null ? mediaKind : "image";
        }
    }

    private final Context appContext;
    private final String sessionToken;
    private final ConcurrentHashMap<String, WallpaperFolderScanner.ScannedEntry> folderEntries = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, FileTarget> nativeFiles = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, FileTarget> folderTranscodeOverrides = new ConcurrentHashMap<>();
    private final AtomicReference<Object> activeOwner = new AtomicReference<>(null);

    private final AtomicLong totalMediaRequests = new AtomicLong(0L);
    private final AtomicLong totalThumbRequests = new AtomicLong(0L);
    private final AtomicLong errorResponses = new AtomicLong(0L);
    private final AtomicBoolean rangePreSeekMode = new AtomicBoolean(false);
    private volatile boolean selftestCompleted = false;
    private volatile String selftestSummary = "尚未执行自检（默认 0-offset 模式）";
    private final ArrayDeque<String> recentLogs = new ArrayDeque<>(MAX_DIAG_LOGS);

    private LocalMediaStreamServer(Context context) {
        this.appContext = context.getApplicationContext();
        this.sessionToken = generateTokenHex();
    }

    private static String generateTokenHex() {
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(32);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    public void claimOwner(Object owner) {
        activeOwner.set(owner);
    }

    public void clearIfOwner(Object owner) {
        if (activeOwner.compareAndSet(owner, null)) {
            folderEntries.clear();
            nativeFiles.clear();
            folderTranscodeOverrides.clear();
        }
    }

    public void replaceFolderEntries(
        Collection<WallpaperFolderScanner.ScannedEntry> newEntries,
        NativeWallpaperRepository repo
    ) {
        folderEntries.clear();
        folderTranscodeOverrides.clear();
        for (WallpaperFolderScanner.ScannedEntry e : newEntries) {
            folderEntries.put(e.id, e);
            if (repo != null && "video".equals(e.mediaKind)) {
                File cached = repo.getTranscodedCacheFile(e.id);
                if (cached != null) {
                    String mime = NativeWallpaperRepository.mimeForFile(cached);
                    folderTranscodeOverrides.put(e.id, new FileTarget(cached, null, mime, "video"));
                }
            }
        }
    }

    public void overrideFolderWithCachedFile(String id, File cachedFile, String mimeType) {
        if (id != null && cachedFile != null && cachedFile.exists() && cachedFile.length() > 0) {
            String mime = (mimeType != null && !mimeType.isEmpty())
                ? mimeType
                : NativeWallpaperRepository.mimeForFile(cachedFile);
            folderTranscodeOverrides.put(id, new FileTarget(cachedFile, null, mime, "video"));
        }
    }

    public void clearFolderOverride(String id) {
        if (id != null) {
            folderTranscodeOverrides.remove(id);
        }
    }

    public File getFolderOverrideFile(String id) {
        if (id == null) return null;
        FileTarget t = folderTranscodeOverrides.get(id);
        if (t != null && t.mediaFile != null && t.mediaFile.exists() && t.mediaFile.length() > 0) {
            return t.mediaFile;
        }
        return null;
    }

    public void replaceNativeEntries(
        Collection<NativeWallpaperRepository.NativeWallpaperRecord> records,
        NativeWallpaperRepository repo
    ) {
        nativeFiles.clear();
        for (NativeWallpaperRepository.NativeWallpaperRecord r : records) {
            File media = repo.getMediaFile(r);
            if (media != null && media.exists() && media.length() > 0) {
                File thumb = repo.getThumbFile(r);
                nativeFiles.put(r.id, new FileTarget(media, thumb, r.mimeType, r.mediaKind));
            }
        }
    }

    public String buildMediaUrl(String id) {
        return "https://localhost/__swb_media__/media/" + id + "?token=" + sessionToken;
    }

    public String buildMediaUrlWithVersion(String id, long versionStamp) {
        return buildMediaUrl(id) + "&v=" + versionStamp;
    }

    public String buildThumbUrl(String id) {
        return "https://localhost/__swb_media__/thumb/" + id + "?token=" + sessionToken;
    }

    public String buildThumbUrlWithVersion(String id, long versionStamp) {
        return buildThumbUrl(id) + "&v=" + versionStamp;
    }

    public String buildSelftestUrl() {
        return "https://localhost/__swb_media__/selftest?token=" + sessionToken;
    }

    public boolean isRangePreSeekMode() {
        return rangePreSeekMode.get();
    }

    public boolean isSelftestCompleted() {
        return selftestCompleted;
    }

    public String getSelftestSummary() {
        return selftestSummary;
    }

    public void setRangePreSeekMode(boolean preSeek) {
        rangePreSeekMode.set(preSeek);
    }

    public void recordSelftestOutcome(
        boolean preSeek,
        String verdict,
        String rawText,
        int httpStatus,
        long elapsedMs
    ) {
        rangePreSeekMode.set(preSeek);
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

    /** 供 BridgeWebViewClient.shouldInterceptRequest 调用；非本服务路径立即返回 null */
    public WebResourceResponse interceptRequest(WebResourceRequest request) {
        if (request == null || request.isForMainFrame()) return null;
        Uri url = request.getUrl();
        if (url == null) return null;
        if (!"https".equalsIgnoreCase(url.getScheme()) || !"localhost".equalsIgnoreCase(url.getHost())) {
            return null;
        }
        String path = url.getPath();
        if (path == null || !path.startsWith(PATH_PREFIX)) return null;

        String method = request.getMethod() != null ? request.getMethod().toUpperCase(Locale.US) : "GET";
        String rangeHeader = getHeaderIgnoreCase(request.getRequestHeaders(), "range");
        String kind = "unknown";
        String id = "-";

        try {
            if ("OPTIONS".equals(method)) {
                Map<String, String> headers = baseHeaders(0, "bytes", null, "no-store");
                headers.put("Allow", "GET, HEAD, OPTIONS");
                return new WebResourceResponse("text/plain", null, 200, "OK", headers, emptyStream());
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                recordLog(kind, id, method, rangeHeader, 405, "text/plain", 0, "reject", "Method Not Allowed");
                return errorResponse(405, "Method Not Allowed", "method");
            }

            if (SELFTEST_PATH.equals(path)) {
                kind = "selftest";
                id = "range";
                String token = url.getQueryParameter("token");
                if (!constantTimeTokenMatches(token)) {
                    recordLog(kind, id, method, rangeHeader, 403, "text/plain", 0, "reject", "Token mismatch");
                    return errorResponse(403, "Forbidden", "token");
                }
                return serveSelftest(method, rangeHeader, "HEAD".equals(method));
            }

            Matcher routeMatcher = ROUTE_PATTERN.matcher(path);
            if (!routeMatcher.matches()) {
                recordLog(kind, id, method, rangeHeader, 404, "text/plain", 0, "reject", "Invalid route");
                return errorResponse(404, "Not Found", "route");
            }
            kind = routeMatcher.group(1);
            id = routeMatcher.group(2);
            if ("media".equals(kind)) {
                totalMediaRequests.incrementAndGet();
            } else {
                totalThumbRequests.incrementAndGet();
            }

            String token = url.getQueryParameter("token");
            if (!constantTimeTokenMatches(token)) {
                recordLog(kind, id, method, rangeHeader, 403, "text/plain", 0, "reject", "Token mismatch");
                return errorResponse(403, "Forbidden", "token");
            }

            boolean headOnly = "HEAD".equals(method);

            FileTarget nativeTarget = nativeFiles.get(id);
            if (nativeTarget != null) {
                if ("thumb".equals(kind)) {
                    return serveNativeThumbnail(id, nativeTarget, headOnly, rangeHeader);
                }
                return serveLocalFile("media", id, method, rangeHeader, nativeTarget.mediaFile, nativeTarget.mimeType, headOnly, "native");
            }

            WallpaperFolderScanner.ScannedEntry folderEntry = folderEntries.get(id);
            if (folderEntry == null) {
                recordLog(kind, id, method, rangeHeader, 404, "text/plain", 0, "miss", "Entry not registered");
                return errorResponse(404, "Not Found", "missing");
            }

            FileTarget override = folderTranscodeOverrides.get(id);
            if ("thumb".equals(kind)) {
                File overrideFile = (override != null && override.mediaFile != null && override.mediaFile.exists() && override.mediaFile.length() > 0)
                    ? override.mediaFile
                    : null;
                return serveFolderThumbnail(id, folderEntry, overrideFile, headOnly, rangeHeader);
            }

            if (override != null && override.mediaFile != null && override.mediaFile.exists() && override.mediaFile.length() > 0) {
                return serveLocalFile("media", id, method, rangeHeader, override.mediaFile, override.mimeType, headOnly, "transcode-cache");
            }
            return serveFolderMedia(id, method, rangeHeader, folderEntry, headOnly);
        } catch (Throwable t) {
            String note = t.getClass().getSimpleName() + ": " + (t.getMessage() != null ? t.getMessage() : "");
            recordLog(kind, id, method, rangeHeader, 500, "text/plain", 0, "error", note);
            return errorResponse(500, "Internal Error", note);
        }
    }

    private WebResourceResponse serveSelftest(
        String method,
        String rangeHeader,
        boolean headOnly
    ) {
        long totalLength = SELFTEST_PAYLOAD.length;
        if (rangeHeader != null && !rangeHeader.isEmpty()) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                Map<String, String> headers = baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store");
                recordLog("selftest", "range", method, rangeHeader, 416, "text/plain", 0, "selftest", "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", headers, emptyStream());
            }
            long start = bounds[0];
            long end = bounds[1];
            long contentLen = end - start + 1L;
            String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
            // selftest 固定返回 0 偏移流，确保 Activity recreate 后重跑自检 100% 幂等
            InputStream stream = headOnly ? emptyStream() : openSelftestRangeStream(start, end, false);
            Map<String, String> headers = baseHeaders(contentLen, "bytes", contentRange, "no-store");
            recordLog("selftest", "range", method, rangeHeader, 206, "text/plain", contentLen, "selftest-0off", "ok");
            return new WebResourceResponse("text/plain", null, 206, "Partial Content", headers, stream);
        }

        InputStream stream = headOnly ? emptyStream() : new ByteArrayInputStream(SELFTEST_PAYLOAD);
        Map<String, String> headers = baseHeaders(totalLength, "bytes", null, "no-store");
        recordLog("selftest", "range", method, rangeHeader, 200, "text/plain", totalLength, "selftest", "ok");
        return new WebResourceResponse("text/plain", null, 200, "OK", headers, stream);
    }

    static InputStream openSelftestRangeStream(long start, long end, boolean preSeek) {
        int contentLen = (int) (end - start + 1L);
        if (preSeek) {
            return new ByteArrayInputStream(SELFTEST_PAYLOAD, (int) start, contentLen);
        }
        return new ByteArrayInputStream(SELFTEST_PAYLOAD, 0, (int) (end + 1L));
    }

    static InputStream openFileRangeStream(File file, long start, long end, boolean preSeek) throws IOException {
        long contentLen = end - start + 1L;
        if (preSeek) {
            return new BoundedRandomAccessInputStream(file, start, contentLen);
        }
        return new BoundedRandomAccessInputStream(file, 0L, end + 1L);
    }

    static InputStream openChannelRangeStream(
        FileInputStream fis,
        Closeable extraCloseable,
        long baseOffset,
        long start,
        long end,
        boolean preSeek
    ) throws IOException {
        long contentLen = end - start + 1L;
        if (preSeek) {
            return new BoundedChannelInputStream(fis, extraCloseable, baseOffset, start, contentLen);
        }
        return new BoundedChannelInputStream(fis, extraCloseable, baseOffset, 0L, end + 1L);
    }

    private WebResourceResponse serveNativeThumbnail(
        String id,
        FileTarget target,
        boolean headOnly,
        String rangeHeader
    ) {
        File thumb = target.thumbFile;
        if ((thumb == null || !thumb.exists() || thumb.length() <= 0) && "video".equals(target.mediaKind)) {
            thumb = WallpaperFolderScanner.getOrCreateVideoThumbnailFromFile(appContext, id, target.mediaFile);
        }
        return serveThumbnailFile(id, thumb, headOnly, rangeHeader, "native-thumb");
    }

    private WebResourceResponse serveFolderThumbnail(
        String id,
        WallpaperFolderScanner.ScannedEntry entry,
        File transcodedOverride,
        boolean headOnly,
        String rangeHeader
    ) {
        File thumb = WallpaperFolderScanner.getOrCreateThumbnail(appContext, entry, transcodedOverride);
        String src = transcodedOverride != null ? "folder-thumb-tx" : "folder-thumb";
        return serveThumbnailFile(id, thumb, headOnly, rangeHeader, src);
    }

    private WebResourceResponse serveThumbnailFile(
        String id,
        File thumb,
        boolean headOnly,
        String rangeHeader,
        String sourceKind
    ) {
        if (thumb == null || !thumb.exists() || thumb.length() <= 0) {
            recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 404, "image/jpeg", 0, sourceKind, "No thumbnail");
            return errorResponse(404, "No Thumbnail", "no-thumb");
        }
        long length = thumb.length();
        try {
            InputStream stream = headOnly ? emptyStream() : new BoundedRandomAccessInputStream(thumb, 0L, length);
            Map<String, String> headers = baseHeaders(length, "bytes", null, "private, max-age=300");
            recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 200, "image/jpeg", length, sourceKind, "ok");
            return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, stream);
        } catch (IOException e) {
            recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 500, "text/plain", 0, sourceKind, e.getMessage());
            return errorResponse(500, "Thumb Read Failed", e.getMessage());
        }
    }

    private WebResourceResponse serveLocalFile(
        String kind,
        String id,
        String method,
        String rangeHeader,
        File file,
        String mimeType,
        boolean headOnly,
        String sourceKind
    ) throws IOException {
        if (file == null || !file.exists() || file.length() <= 0) {
            recordLog(kind, id, method, rangeHeader, 404, mimeType, 0, sourceKind, "File unavailable");
            return errorResponse(404, "File Unavailable", "missing-file");
        }
        long totalLength = file.length();
        if (rangeHeader != null && !rangeHeader.isEmpty()) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                Map<String, String> headers = baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store");
                recordLog(kind, id, method, rangeHeader, 416, mimeType, 0, sourceKind, "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", headers, emptyStream());
            }
            long start = bounds[0];
            long end = bounds[1];
            long contentLen = end - start + 1;
            boolean preSeek = rangePreSeekMode.get();
            String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
            InputStream stream = headOnly ? emptyStream() : openFileRangeStream(file, start, end, preSeek);
            Map<String, String> headers = baseHeaders(contentLen, "bytes", contentRange, "no-store");
            String modeNote = preSeek ? "pre-seek" : "0-offset";
            recordLog(kind, id, method, rangeHeader, 206, mimeType, contentLen, sourceKind, modeNote);
            return new WebResourceResponse(mimeType, null, 206, "Partial Content", headers, stream);
        }

        InputStream stream = headOnly ? emptyStream() : new BoundedRandomAccessInputStream(file, 0L, totalLength);
        Map<String, String> headers = baseHeaders(totalLength, "bytes", null, "no-store");
        recordLog(kind, id, method, rangeHeader, 200, mimeType, totalLength, sourceKind, "ok");
        return new WebResourceResponse(mimeType, null, 200, "OK", headers, stream);
    }

    private WebResourceResponse serveFolderMedia(
        String id,
        String method,
        String rangeHeader,
        WallpaperFolderScanner.ScannedEntry entry,
        boolean headOnly
    ) throws IOException {
        long fileTotal = -1L;
        try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(entry.mediaUri, "r")) {
            if (afd == null) {
                recordLog("media", id, method, rangeHeader, 404, entry.mimeType, 0, "folder-saf", "AFD null");
                return errorResponse(404, "File Unavailable", "afd-null");
            }
            fileTotal = afd.getLength();
            if (fileTotal < 0) {
                ParcelFileDescriptor pfd = afd.getParcelFileDescriptor();
                if (pfd != null) fileTotal = pfd.getStatSize();
            }
        }

        long baseSlice = Math.max(0L, entry.sliceOffset);
        long totalLength;
        if (entry.sliceLength > 0) {
            totalLength = (fileTotal > 0)
                ? Math.min(entry.sliceLength, Math.max(0L, fileTotal - baseSlice))
                : entry.sliceLength;
        } else {
            totalLength = fileTotal >= 0 ? fileTotal : (entry.sizeBytes > 0 ? entry.sizeBytes : -1L);
        }

        String srcKind = entry.sliceLength > 0 ? "folder-mpkg-slice" : "folder-saf";
        if (rangeHeader != null && !rangeHeader.isEmpty() && totalLength > 0) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                Map<String, String> headers = baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store");
                recordLog("media", id, method, rangeHeader, 416, entry.mimeType, 0, srcKind, "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", headers, emptyStream());
            }
            long start = bounds[0];
            long end = bounds[1];
            long contentLen = end - start + 1;
            boolean preSeek = rangePreSeekMode.get();
            long streamRelStart = preSeek ? (baseSlice + start) : baseSlice;
            long streamLen = preSeek ? contentLen : (end + 1L);
            String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
            InputStream stream = headOnly
                ? emptyStream()
                : new BoundedAfdInputStream(appContext, entry.mediaUri, streamRelStart, streamLen);
            Map<String, String> headers = baseHeaders(contentLen, "bytes", contentRange, "no-store");
            String modeNote = preSeek ? "pre-seek" : "0-offset";
            recordLog("media", id, method, rangeHeader, 206, entry.mimeType, contentLen, srcKind, modeNote);
            return new WebResourceResponse(entry.mimeType, null, 206, "Partial Content", headers, stream);
        }

        String acceptRanges = totalLength > 0 ? "bytes" : "none";
        InputStream stream = headOnly
            ? emptyStream()
            : new BoundedAfdInputStream(appContext, entry.mediaUri, baseSlice, totalLength);
        Map<String, String> headers = baseHeaders(totalLength, acceptRanges, null, "no-store");
        recordLog("media", id, method, rangeHeader, 200, entry.mimeType, totalLength, srcKind, "ok");
        return new WebResourceResponse(entry.mimeType, null, 200, "OK", headers, stream);
    }

    public String formatDiagnosticsSummary() {
        StringBuilder sb = new StringBuilder();
        sb.append("拦截模式: 同源 HTTPS 进程内拦截 (https://localhost/__swb_media__/)\n");
        sb.append("Range 模式: ")
            .append(rangePreSeekMode.get() ? "pre-seek（服务端预定位）" : "0-offset（WebView 自动 skip）")
            .append('\n');
        sb.append("内核自检: ").append(selftestSummary).append('\n');
        sb.append("已注册资源: folder=").append(folderEntries.size())
            .append(", overrides=").append(folderTranscodeOverrides.size())
            .append(", native=").append(nativeFiles.size()).append('\n');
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

    private void recordLog(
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

    private static Map<String, String> baseHeaders(
        long contentLength,
        String acceptRanges,
        String contentRange,
        String cacheControl
    ) {
        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", acceptRanges);
        h.put("X-Content-Type-Options", "nosniff");
        if (contentLength >= 0) {
            h.put("Content-Length", String.valueOf(contentLength));
        }
        if (contentRange != null) {
            h.put("Content-Range", contentRange);
        }
        if (cacheControl != null) {
            h.put("Cache-Control", cacheControl);
        }
        return h;
    }

    private static WebResourceResponse errorResponse(int code, String reason, String body) {
        byte[] bytes = (body != null ? body : reason).getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = baseHeaders(bytes.length, "none", null, "no-store");
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, headers, new ByteArrayInputStream(bytes));
    }

    private static InputStream emptyStream() {
        return new ByteArrayInputStream(new byte[0]);
    }

    private static String getHeaderIgnoreCase(Map<String, String> headers, String lowerName) {
        if (headers == null || headers.isEmpty()) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(lowerName)) {
                return e.getValue();
            }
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
                if (suffix <= 0) return null;
                long start = Math.max(0L, total - suffix);
                return new long[] { start, total - 1 };
            }
            long start = Long.parseLong(startStr);
            long end = endStr.isEmpty() ? total - 1 : Math.min(Long.parseLong(endStr), total - 1);
            if (start < 0 || start >= total || start > end) return null;
            return new long[] { start, end };
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private boolean constantTimeTokenMatches(String supplied) {
        if (supplied == null || supplied.length() != sessionToken.length()) return false;
        return MessageDigest.isEqual(
            supplied.getBytes(StandardCharsets.US_ASCII),
            sessionToken.getBytes(StandardCharsets.US_ASCII)
        );
    }

    /** 基于 RandomAccessFile 的有界输入流，skip() 走 O(1) seek，close() 安全释放文件句柄 */
    static final class BoundedRandomAccessInputStream extends InputStream {
        private final RandomAccessFile raf;
        private long remaining;
        private final AtomicBoolean closed = new AtomicBoolean(false);

        BoundedRandomAccessInputStream(File file, long start, long length) throws IOException {
            this.raf = new RandomAccessFile(file, "r");
            try {
                if (start > 0) this.raf.seek(start);
                this.remaining = Math.max(0L, length);
            } catch (IOException e) {
                this.raf.close();
                throw e;
            }
        }

        @Override
        public int read() throws IOException {
            if (closed.get() || remaining <= 0) return -1;
            int b = raf.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (closed.get() || remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = raf.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (closed.get() || n <= 0L || remaining <= 0L) return 0L;
            long fp = raf.getFilePointer();
            long fileLen = raf.length();
            long availInFile = Math.max(0L, fileLen - fp);
            long toSkip = Math.min(Math.min(n, remaining), availInFile);
            if (toSkip <= 0L) return 0L;
            raf.seek(fp + toSkip);
            remaining -= toSkip;
            return toSkip;
        }

        @Override
        public void close() throws IOException {
            if (closed.compareAndSet(false, true)) {
                raf.close();
            }
        }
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

    /** 基于 FileInputStream/FileChannel 的有界输入流，skip() 优先走 O(1) FileChannel.position() */
    static final class BoundedChannelInputStream extends InputStream {
        private final FileInputStream fis;
        private final Closeable extraCloseable;
        private long remaining; // <0 表示读到 EOF
        private final AtomicBoolean closed = new AtomicBoolean(false);

        BoundedChannelInputStream(
            FileInputStream fis,
            Closeable extraCloseable,
            long baseOffset,
            long relStart,
            long length
        ) throws IOException {
            this.fis = fis;
            this.extraCloseable = extraCloseable;
            long base = Math.max(0L, baseOffset);
            long offset = Math.max(0L, relStart);
            if (offset > 0L) {
                boolean seeked = false;
                try {
                    FileChannel ch = fis.getChannel();
                    if (ch != null) {
                        ch.position(base + offset);
                        seeked = true;
                    }
                } catch (IOException | RuntimeException ignored) {
                    seeked = false;
                }
                if (!seeked) {
                    skipFullyCounted(fis, offset);
                }
            }
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (closed.get() || remaining == 0L) return -1;
            int b = fis.read();
            if (b >= 0 && remaining > 0L) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (closed.get() || remaining == 0L) return -1;
            int toRead = remaining > 0L ? (int) Math.min(len, remaining) : len;
            int n = fis.read(b, off, toRead);
            if (n > 0 && remaining > 0L) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (closed.get() || n <= 0L || remaining == 0L) return 0L;
            long max = remaining > 0L ? Math.min(n, remaining) : n;
            try {
                FileChannel ch = fis.getChannel();
                if (ch != null) {
                    long cur = ch.position();
                    long size = ch.size();
                    if (cur >= 0L && size > 0L) {
                        long availInFile = Math.max(0L, size - cur);
                        long toSkip = Math.min(max, availInFile);
                        if (toSkip <= 0L) return 0L;
                        ch.position(cur + toSkip);
                        if (remaining > 0L) remaining -= toSkip;
                        return toSkip;
                    }
                }
            } catch (IOException | RuntimeException ignored) {
                // 非可寻址流回退至循环 skipFullyCounted
            }
            long skipped = skipFullyCounted(fis, max);
            if (skipped > 0L && remaining > 0L) remaining -= skipped;
            return skipped;
        }

        @Override
        public void close() throws IOException {
            if (closed.compareAndSet(false, true)) {
                try {
                    fis.close();
                } finally {
                    if (extraCloseable != null) {
                        extraCloseable.close();
                    }
                }
            }
        }
    }

    /** 基于 AssetFileDescriptor 的有界输入流，委托 BoundedChannelInputStream 并确保双句柄释放 */
    private static final class BoundedAfdInputStream extends InputStream {
        private final BoundedChannelInputStream delegate;

        BoundedAfdInputStream(Context ctx, Uri uri, long relStart, long length) throws IOException {
            AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r");
            if (afd == null) {
                throw new IOException("无法打开 SAF 媒体描述符");
            }
            FileInputStream stream = null;
            try {
                stream = afd.createInputStream();
                long base = Math.max(0L, afd.getStartOffset());
                this.delegate = new BoundedChannelInputStream(stream, afd, base, relStart, length);
            } catch (IOException | RuntimeException e) {
                if (stream != null) {
                    try { stream.close(); } catch (IOException ignored) {}
                }
                try { afd.close(); } catch (IOException ignored) {}
                throw e;
            }
        }

        @Override
        public int read() throws IOException {
            return delegate.read();
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            return delegate.read(b, off, len);
        }

        @Override
        public long skip(long n) throws IOException {
            return delegate.skip(n);
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }
}
