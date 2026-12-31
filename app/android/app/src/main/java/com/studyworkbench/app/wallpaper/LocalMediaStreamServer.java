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
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Collection;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 同源 HTTPS 进程内壁纸媒体拦截器（彻底淘汰跨协议 http://127.0.0.1 本地端口）：
 * - 拦截 https://localhost/__swb_media__/(media|thumb)/<id>?token=<sessionToken> 与 /selftest；
 * - 严格安全边界：仅放行同源非主文档请求（!isForMainFrame()）、白名单 ID 与 128-bit 常量时间 Token；
 * - 二进制 WebResourceResponse 的 encoding 严格传 null（禁止 "UTF-8"）；
 * - 流实现委托 BoundedMediaStreams，诊断委托 MediaStreamDiagnostics，Range/头工具委托 MediaStreamHttpUtils。
 */
public final class LocalMediaStreamServer {
    public static final String PATH_PREFIX = "/__swb_media__/";
    public static final String SELFTEST_PATH = "/__swb_media__/selftest";
    static final byte[] SELFTEST_PAYLOAD = "0123456789ABCDEF".getBytes(StandardCharsets.US_ASCII);
    private static final Pattern ROUTE_PATTERN = Pattern.compile("^/__swb_media__/(media|thumb)/([a-z0-9_]{12,32})$");

    private static volatile LocalMediaStreamServer sInstance;

    public static LocalMediaStreamServer getInstance(Context context) {
        if (sInstance == null) {
            synchronized (LocalMediaStreamServer.class) {
                if (sInstance == null) sInstance = new LocalMediaStreamServer(context.getApplicationContext());
            }
        }
        return sInstance;
    }

    static final class FileTarget {
        final File mediaFile;
        final File thumbFile;
        final String mimeType;
        final String mediaKind;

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
    private final AtomicBoolean rangePreSeekMode = new AtomicBoolean(false);
    private final MediaStreamDiagnostics diagnostics = new MediaStreamDiagnostics();

    private LocalMediaStreamServer(Context context) {
        this.appContext = context.getApplicationContext();
        this.sessionToken = generateTokenHex();
    }

    private static String generateTokenHex() {
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(32);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    public void claimOwner(Object owner) { activeOwner.set(owner); }

    public void clearIfOwner(Object owner) {
        if (activeOwner.compareAndSet(owner, null)) {
            folderEntries.clear();
            nativeFiles.clear();
            folderTranscodeOverrides.clear();
        }
    }

    public void replaceFolderEntries(Collection<WallpaperFolderScanner.ScannedEntry> newEntries, NativeWallpaperRepository repo) {
        folderEntries.clear();
        folderTranscodeOverrides.clear();
        for (WallpaperFolderScanner.ScannedEntry e : newEntries) {
            folderEntries.put(e.id, e);
            if (repo != null && "video".equals(e.mediaKind)) {
                File cached = repo.getTranscodedCacheFile(e.id);
                if (cached != null) {
                    folderTranscodeOverrides.put(e.id, new FileTarget(cached, null, NativeWallpaperRepository.mimeForFile(cached), "video"));
                }
            }
        }
    }

    public void overrideFolderWithCachedFile(String id, File cachedFile, String mimeType) {
        if (id != null && cachedFile != null && cachedFile.exists() && cachedFile.length() > 0L) {
            String mime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : NativeWallpaperRepository.mimeForFile(cachedFile);
            folderTranscodeOverrides.put(id, new FileTarget(cachedFile, null, mime, "video"));
        }
    }

    public void clearFolderOverride(String id) {
        if (id != null) folderTranscodeOverrides.remove(id);
    }

    public File getFolderOverrideFile(String id) {
        if (id == null) return null;
        FileTarget t = folderTranscodeOverrides.get(id);
        return (t != null && t.mediaFile != null && t.mediaFile.exists() && t.mediaFile.length() > 0L) ? t.mediaFile : null;
    }

    public void replaceNativeEntries(Collection<NativeWallpaperRepository.NativeWallpaperRecord> records, NativeWallpaperRepository repo) {
        nativeFiles.clear();
        for (NativeWallpaperRepository.NativeWallpaperRecord r : records) {
            File media = repo.getMediaFile(r);
            if (media != null && media.exists() && media.length() > 0L) {
                nativeFiles.put(r.id, new FileTarget(media, repo.getThumbFile(r), r.mimeType, r.mediaKind));
            }
        }
    }

    public String buildMediaUrl(String id) { return "https://localhost/__swb_media__/media/" + id + "?token=" + sessionToken; }
    public String buildMediaUrlWithVersion(String id, long v) { return buildMediaUrl(id) + "&v=" + v; }
    public String buildThumbUrl(String id) { return "https://localhost/__swb_media__/thumb/" + id + "?token=" + sessionToken; }
    public String buildThumbUrlWithVersion(String id, long v) { return buildThumbUrl(id) + "&v=" + v; }
    public String buildSelftestUrl() { return "https://localhost/__swb_media__/selftest?token=" + sessionToken; }
    public boolean isRangePreSeekMode() { return rangePreSeekMode.get(); }
    public boolean isSelftestCompleted() { return diagnostics.isSelftestCompleted(); }
    public String getSelftestSummary() { return diagnostics.getSelftestSummary(); }
    public void setRangePreSeekMode(boolean preSeek) { rangePreSeekMode.set(preSeek); }

    public void recordSelftestOutcome(boolean preSeek, String verdict, String rawText, int httpStatus, long elapsedMs) {
        rangePreSeekMode.set(preSeek);
        diagnostics.recordSelftestOutcome(preSeek, verdict, rawText, httpStatus, elapsedMs);
    }

    public String formatDiagnosticsSummary() {
        return diagnostics.formatSummary(rangePreSeekMode.get(), folderEntries.size(), folderTranscodeOverrides.size(), nativeFiles.size());
    }

    /** 供 BridgeWebViewClient.shouldInterceptRequest 调用；非本服务路径立即返回 null */
    public WebResourceResponse interceptRequest(WebResourceRequest request) {
        if (request == null || request.isForMainFrame()) return null;
        Uri url = request.getUrl();
        if (url == null || !"https".equalsIgnoreCase(url.getScheme()) || !"localhost".equalsIgnoreCase(url.getHost())) return null;
        String path = url.getPath();
        if (path == null || !path.startsWith(PATH_PREFIX)) return null;

        String method = request.getMethod() != null ? request.getMethod().toUpperCase(Locale.US) : "GET";
        String rangeHeader = MediaStreamHttpUtils.getHeaderIgnoreCase(request.getRequestHeaders(), "range");
        String kind = "unknown";
        String id = "-";

        try {
            if ("OPTIONS".equals(method)) {
                Map<String, String> headers = MediaStreamHttpUtils.baseHeaders(0, "bytes", null, "no-store");
                headers.put("Allow", "GET, HEAD, OPTIONS");
                return new WebResourceResponse("text/plain", null, 200, "OK", headers, MediaStreamHttpUtils.emptyStream());
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                diagnostics.recordLog(kind, id, method, rangeHeader, 405, "text/plain", 0, "reject", "Method Not Allowed");
                return MediaStreamHttpUtils.errorResponse(405, "Method Not Allowed", "method");
            }
            if (SELFTEST_PATH.equals(path)) {
                if (!constantTimeTokenMatches(url.getQueryParameter("token"))) {
                    diagnostics.recordLog("selftest", "range", method, rangeHeader, 403, "text/plain", 0, "reject", "Token mismatch");
                    return MediaStreamHttpUtils.errorResponse(403, "Forbidden", "token");
                }
                return serveSelftest(method, rangeHeader, "HEAD".equals(method));
            }

            Matcher routeMatcher = ROUTE_PATTERN.matcher(path);
            if (!routeMatcher.matches()) {
                diagnostics.recordLog(kind, id, method, rangeHeader, 404, "text/plain", 0, "reject", "Invalid route");
                return MediaStreamHttpUtils.errorResponse(404, "Not Found", "route");
            }
            kind = routeMatcher.group(1);
            id = routeMatcher.group(2);
            if ("media".equals(kind)) diagnostics.incrementMedia();
            else diagnostics.incrementThumb();

            if (!constantTimeTokenMatches(url.getQueryParameter("token"))) {
                diagnostics.recordLog(kind, id, method, rangeHeader, 403, "text/plain", 0, "reject", "Token mismatch");
                return MediaStreamHttpUtils.errorResponse(403, "Forbidden", "token");
            }

            boolean headOnly = "HEAD".equals(method);
            FileTarget nativeTarget = nativeFiles.get(id);
            if (nativeTarget != null) {
                if ("thumb".equals(kind)) {
                    File thumb = nativeTarget.thumbFile;
                    if ((thumb == null || !thumb.exists() || thumb.length() <= 0L) && "video".equals(nativeTarget.mediaKind)) {
                        thumb = WallpaperThumbnailStore.getOrCreateVideoThumbnailFromFile(appContext, id, nativeTarget.mediaFile);
                    }
                    return serveThumbnailFile(id, thumb, headOnly, rangeHeader, "native-thumb");
                }
                return serveLocalFile("media", id, method, rangeHeader, nativeTarget.mediaFile, nativeTarget.mimeType, headOnly, "native");
            }

            WallpaperFolderScanner.ScannedEntry folderEntry = folderEntries.get(id);
            if (folderEntry == null) {
                diagnostics.recordLog(kind, id, method, rangeHeader, 404, "text/plain", 0, "miss", "Entry not registered");
                return MediaStreamHttpUtils.errorResponse(404, "Not Found", "missing");
            }

            FileTarget override = folderTranscodeOverrides.get(id);
            File overrideFile = (override != null && override.mediaFile != null && override.mediaFile.exists() && override.mediaFile.length() > 0L)
                ? override.mediaFile : null;
            if ("thumb".equals(kind)) {
                File thumb = WallpaperThumbnailStore.getOrCreateFolderThumbnail(appContext, folderEntry, overrideFile);
                return serveThumbnailFile(id, thumb, headOnly, rangeHeader, overrideFile != null ? "folder-thumb-tx" : "folder-thumb");
            }
            if (overrideFile != null) {
                return serveLocalFile("media", id, method, rangeHeader, overrideFile, override.mimeType, headOnly, "transcode-cache");
            }
            return serveFolderMedia(id, method, rangeHeader, folderEntry, headOnly);
        } catch (Throwable t) {
            String note = t.getClass().getSimpleName() + ": " + (t.getMessage() != null ? t.getMessage() : "");
            diagnostics.recordLog(kind, id, method, rangeHeader, 500, "text/plain", 0, "error", note);
            return MediaStreamHttpUtils.errorResponse(500, "Internal Error", note);
        }
    }

    private WebResourceResponse serveSelftest(String method, String rangeHeader, boolean headOnly) {
        long totalLength = SELFTEST_PAYLOAD.length;
        if (rangeHeader != null && !rangeHeader.isEmpty()) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                diagnostics.recordLog("selftest", "range", method, rangeHeader, 416, "text/plain", 0, "selftest", "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable",
                    MediaStreamHttpUtils.baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store"), MediaStreamHttpUtils.emptyStream());
            }
            long contentLen = bounds[1] - bounds[0] + 1L;
            // selftest 固定返回 0 偏移流，确保 Activity recreate 后重跑自检 100% 幂等
            InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : openSelftestRangeStream(bounds[0], bounds[1], false);
            diagnostics.recordLog("selftest", "range", method, rangeHeader, 206, "text/plain", contentLen, "selftest-0off", "ok");
            return new WebResourceResponse("text/plain", null, 206, "Partial Content",
                MediaStreamHttpUtils.baseHeaders(contentLen, "bytes", "bytes " + bounds[0] + "-" + bounds[1] + "/" + totalLength, "no-store"), stream);
        }
        InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : new ByteArrayInputStream(SELFTEST_PAYLOAD);
        diagnostics.recordLog("selftest", "range", method, rangeHeader, 200, "text/plain", totalLength, "selftest", "ok");
        return new WebResourceResponse("text/plain", null, 200, "OK",
            MediaStreamHttpUtils.baseHeaders(totalLength, "bytes", null, "no-store"), stream);
    }

    private WebResourceResponse serveThumbnailFile(String id, File thumb, boolean headOnly, String rangeHeader, String sourceKind) {
        if (thumb == null || !thumb.exists() || thumb.length() <= 0L) {
            diagnostics.recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 404, "image/jpeg", 0, sourceKind, "No thumbnail");
            return MediaStreamHttpUtils.errorResponse(404, "No Thumbnail", "no-thumb");
        }
        long length = thumb.length();
        try {
            InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : new BoundedMediaStreams.BoundedRandomAccessInputStream(thumb, 0L, length);
            diagnostics.recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 200, "image/jpeg", length, sourceKind, "ok");
            return new WebResourceResponse("image/jpeg", null, 200, "OK", MediaStreamHttpUtils.baseHeaders(length, "bytes", null, "private, max-age=300"), stream);
        } catch (IOException e) {
            diagnostics.recordLog("thumb", id, headOnly ? "HEAD" : "GET", rangeHeader, 500, "text/plain", 0, sourceKind, e.getMessage());
            return MediaStreamHttpUtils.errorResponse(500, "Thumb Read Failed", e.getMessage());
        }
    }

    private WebResourceResponse serveLocalFile(String kind, String id, String method, String rangeHeader, File file, String mimeType, boolean headOnly, String sourceKind) throws IOException {
        if (file == null || !file.exists() || file.length() <= 0L) {
            diagnostics.recordLog(kind, id, method, rangeHeader, 404, mimeType, 0, sourceKind, "File unavailable");
            return MediaStreamHttpUtils.errorResponse(404, "File Unavailable", "missing-file");
        }
        long totalLength = file.length();
        if (rangeHeader != null && !rangeHeader.isEmpty()) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                diagnostics.recordLog(kind, id, method, rangeHeader, 416, mimeType, 0, sourceKind, "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable",
                    MediaStreamHttpUtils.baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store"), MediaStreamHttpUtils.emptyStream());
            }
            long contentLen = bounds[1] - bounds[0] + 1L;
            boolean preSeek = rangePreSeekMode.get();
            InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : BoundedMediaStreams.openFileRangeStream(file, bounds[0], bounds[1], preSeek);
            diagnostics.recordLog(kind, id, method, rangeHeader, 206, mimeType, contentLen, sourceKind, preSeek ? "pre-seek" : "0-offset");
            return new WebResourceResponse(mimeType, null, 206, "Partial Content",
                MediaStreamHttpUtils.baseHeaders(contentLen, "bytes", "bytes " + bounds[0] + "-" + bounds[1] + "/" + totalLength, "no-store"), stream);
        }
        InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : new BoundedMediaStreams.BoundedRandomAccessInputStream(file, 0L, totalLength);
        diagnostics.recordLog(kind, id, method, rangeHeader, 200, mimeType, totalLength, sourceKind, "ok");
        return new WebResourceResponse(mimeType, null, 200, "OK", MediaStreamHttpUtils.baseHeaders(totalLength, "bytes", null, "no-store"), stream);
    }

    private WebResourceResponse serveFolderMedia(String id, String method, String rangeHeader, WallpaperFolderScanner.ScannedEntry entry, boolean headOnly) throws IOException {
        long fileTotal;
        try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(entry.mediaUri, "r")) {
            if (afd == null) {
                diagnostics.recordLog("media", id, method, rangeHeader, 404, entry.mimeType, 0, "folder-saf", "AFD null");
                return MediaStreamHttpUtils.errorResponse(404, "File Unavailable", "afd-null");
            }
            fileTotal = afd.getLength();
            if (fileTotal < 0L) {
                ParcelFileDescriptor pfd = afd.getParcelFileDescriptor();
                if (pfd != null) fileTotal = pfd.getStatSize();
            }
        }
        long baseSlice = Math.max(0L, entry.sliceOffset);
        long totalLength = entry.sliceLength > 0L
            ? (fileTotal > 0L ? Math.min(entry.sliceLength, Math.max(0L, fileTotal - baseSlice)) : entry.sliceLength)
            : (fileTotal >= 0L ? fileTotal : (entry.sizeBytes > 0L ? entry.sizeBytes : -1L));
        String srcKind = entry.sliceLength > 0L ? "folder-mpkg-slice" : "folder-saf";

        if (rangeHeader != null && !rangeHeader.isEmpty() && totalLength > 0L) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                diagnostics.recordLog("media", id, method, rangeHeader, 416, entry.mimeType, 0, srcKind, "Range not satisfiable");
                return new WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable",
                    MediaStreamHttpUtils.baseHeaders(0, "bytes", "bytes */" + totalLength, "no-store"), MediaStreamHttpUtils.emptyStream());
            }
            long contentLen = bounds[1] - bounds[0] + 1L;
            boolean preSeek = rangePreSeekMode.get();
            InputStream stream = headOnly
                ? MediaStreamHttpUtils.emptyStream()
                : new BoundedMediaStreams.BoundedAfdInputStream(appContext, entry.mediaUri, preSeek ? (baseSlice + bounds[0]) : baseSlice, preSeek ? contentLen : (bounds[1] + 1L));
            diagnostics.recordLog("media", id, method, rangeHeader, 206, entry.mimeType, contentLen, srcKind, preSeek ? "pre-seek" : "0-offset");
            return new WebResourceResponse(entry.mimeType, null, 206, "Partial Content",
                MediaStreamHttpUtils.baseHeaders(contentLen, "bytes", "bytes " + bounds[0] + "-" + bounds[1] + "/" + totalLength, "no-store"), stream);
        }
        InputStream stream = headOnly ? MediaStreamHttpUtils.emptyStream() : new BoundedMediaStreams.BoundedAfdInputStream(appContext, entry.mediaUri, baseSlice, totalLength);
        diagnostics.recordLog("media", id, method, rangeHeader, 200, entry.mimeType, totalLength, srcKind, "ok");
        return new WebResourceResponse(entry.mimeType, null, 200, "OK", MediaStreamHttpUtils.baseHeaders(totalLength, totalLength > 0L ? "bytes" : "none", null, "no-store"), stream);
    }

    static InputStream openSelftestRangeStream(long start, long end, boolean preSeek) {
        return preSeek
            ? new ByteArrayInputStream(SELFTEST_PAYLOAD, (int) start, (int) (end - start + 1L))
            : new ByteArrayInputStream(SELFTEST_PAYLOAD, 0, (int) (end + 1L));
    }
    static InputStream openFileRangeStream(File file, long start, long end, boolean preSeek) throws IOException {
        return BoundedMediaStreams.openFileRangeStream(file, start, end, preSeek);
    }
    static InputStream openChannelRangeStream(FileInputStream fis, Closeable extra, long base, long start, long end, boolean preSeek) throws IOException {
        return BoundedMediaStreams.openChannelRangeStream(fis, extra, base, start, end, preSeek);
    }
    static long skipFullyCounted(InputStream in, long bytes) throws IOException { return MediaIoUtils.skipFullyCounted(in, bytes); }
    static long[] parseRange(String header, long total) { return MediaStreamHttpUtils.parseRange(header, total); }

    private boolean constantTimeTokenMatches(String supplied) {
        if (supplied == null || supplied.length() != sessionToken.length()) return false;
        return MessageDigest.isEqual(supplied.getBytes(StandardCharsets.US_ASCII), sessionToken.getBytes(StandardCharsets.US_ASCII));
    }
}
