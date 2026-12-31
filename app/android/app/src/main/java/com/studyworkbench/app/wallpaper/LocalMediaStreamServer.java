package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.os.ParcelFileDescriptor;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Collection;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 仅绑定 127.0.0.1 随机端口的统一本地壁纸媒体流服务：
 * - 统一托管「公共文件夹 SAF / .mpkg 切片」「原生私有壁纸文件」「FFmpeg 转码缓存文件」；
 * - 128-bit 随机会话 Token（常量时间校验）+ 严格白名单 ID（^[a-z0-9_]{12,32}$），绝不接受路径或 URI；
 * - 私有文件直接基于 RandomAccessFile 提供高性能 HTTP 206 Partial Content；
 * - CORS 仅按请求 Origin 白名单回显（https/http localhost 与 127.0.0.1），带 Vary: Origin；
 * - 8 线程守护池避免并发 Range / 缩略图互相阻塞；SAF 长度未知时不伪造 206。
 */
public final class LocalMediaStreamServer {
    private static final Pattern ROUTE_PATTERN = Pattern.compile("^/(media|thumb)/([a-z0-9_]{12,32})$");
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=(\\d*)-(\\d*)$");
    private static final Pattern ORIGIN_ALLOW_PATTERN = Pattern.compile(
        "^https?://(localhost|127\\.0\\.0\\.1)(:\\d{1,5})?$",
        Pattern.CASE_INSENSITIVE
    );
    private static final int COPY_BUF_SIZE = 64 * 1024;
    private static final String DEFAULT_ALLOWED_ORIGIN = "https://localhost";

    private static final class FileTarget {
        final File mediaFile;
        final File thumbFile; // 可为 null
        final String mimeType;

        FileTarget(File mediaFile, File thumbFile, String mimeType) {
            this.mediaFile = mediaFile;
            this.thumbFile = thumbFile;
            this.mimeType = mimeType;
        }
    }

    private final Context appContext;
    private final String sessionToken;
    private final ConcurrentHashMap<String, WallpaperFolderScanner.ScannedEntry> folderEntries = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, FileTarget> nativeFiles = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, File> folderTranscodeOverrides = new ConcurrentHashMap<>();
    private final ExecutorService workerPool;
    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running = false;
    private int port = -1;

    public LocalMediaStreamServer(Context context) {
        this.appContext = context.getApplicationContext();
        this.sessionToken = generateTokenHex();
        this.workerPool = Executors.newFixedThreadPool(8, r -> {
            Thread t = new Thread(r, "swb-wp-stream");
            t.setDaemon(true);
            return t;
        });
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

    public synchronized void start() throws IOException {
        if (running) return;
        serverSocket = new ServerSocket(0, 24, InetAddress.getLoopbackAddress());
        port = serverSocket.getLocalPort();
        running = true;
        acceptThread = new Thread(this::acceptLoop, "swb-wp-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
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
                    folderTranscodeOverrides.put(e.id, cached);
                }
            }
        }
    }

    public void overrideFolderWithCachedFile(String id, File cachedFile) {
        if (id != null && cachedFile != null && cachedFile.exists() && cachedFile.length() > 0) {
            folderTranscodeOverrides.put(id, cachedFile);
        }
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
                nativeFiles.put(r.id, new FileTarget(media, thumb, r.mimeType));
            }
        }
    }

    public String buildMediaUrl(String id) {
        return "http://127.0.0.1:" + port + "/media/" + id + "?token=" + sessionToken;
    }

    public String buildMediaUrlWithVersion(String id, long versionStamp) {
        return buildMediaUrl(id) + "&v=" + versionStamp;
    }

    public String buildThumbUrl(String id) {
        return "http://127.0.0.1:" + port + "/thumb/" + id + "?token=" + sessionToken;
    }

    public boolean isRunning() {
        return running && port > 0;
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket client = serverSocket.accept();
                workerPool.execute(() -> handleClient(client));
            } catch (IOException e) {
                if (!running) break;
            }
        }
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(new BufferedInputStream(s.getInputStream()), StandardCharsets.US_ASCII)
            );
            OutputStream out = new BufferedOutputStream(s.getOutputStream(), COPY_BUF_SIZE);

            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendSimpleError(out, 400, "Bad Request", DEFAULT_ALLOWED_ORIGIN);
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            String target = parts[1];

            String rangeHeader = null;
            String requestOrigin = null;
            String line;
            int headerCount = 0;
            while ((line = reader.readLine()) != null && !line.isEmpty() && headerCount++ < 64) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String name = line.substring(0, colon).trim().toLowerCase(Locale.US);
                    String val = line.substring(colon + 1).trim();
                    if ("range".equals(name)) {
                        rangeHeader = val;
                    } else if ("origin".equals(name)) {
                        requestOrigin = val;
                    }
                }
            }
            String allowOrigin = resolveAllowedOrigin(requestOrigin);

            if ("OPTIONS".equals(method)) {
                sendHeaders(out, 204, "No Content", null, 0, null, null, "bytes", allowOrigin);
                out.flush();
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendSimpleError(out, 405, "Method Not Allowed", allowOrigin);
                return;
            }

            boolean headOnly = "HEAD".equals(method);
            String path = target;
            String query = "";
            int qIdx = target.indexOf('?');
            if (qIdx >= 0) {
                path = target.substring(0, qIdx);
                query = target.substring(qIdx + 1);
            }

            String token = extractQueryParam(query, "token");
            if (!constantTimeTokenMatches(token)) {
                sendSimpleError(out, 403, "Forbidden", allowOrigin);
                return;
            }

            Matcher routeMatcher = ROUTE_PATTERN.matcher(path);
            if (!routeMatcher.matches()) {
                sendSimpleError(out, 404, "Not Found", allowOrigin);
                return;
            }
            String kind = routeMatcher.group(1);
            String id = routeMatcher.group(2);

            FileTarget nativeTarget = nativeFiles.get(id);
            if (nativeTarget != null) {
                if ("thumb".equals(kind)) {
                    serveFileThumbnail(out, nativeTarget.thumbFile, headOnly, allowOrigin);
                } else {
                    serveLocalFile(out, nativeTarget.mediaFile, nativeTarget.mimeType, rangeHeader, headOnly, allowOrigin);
                }
                return;
            }

            WallpaperFolderScanner.ScannedEntry folderEntry = folderEntries.get(id);
            if (folderEntry == null) {
                sendSimpleError(out, 404, "Not Found", allowOrigin);
                return;
            }

            if ("thumb".equals(kind)) {
                serveFolderThumbnail(out, folderEntry, headOnly, allowOrigin);
            } else {
                File override = folderTranscodeOverrides.get(id);
                if (override != null && override.exists() && override.length() > 0) {
                    serveLocalFile(out, override, "video/mp4", rangeHeader, headOnly, allowOrigin);
                } else {
                    serveFolderMedia(out, folderEntry, rangeHeader, headOnly, allowOrigin);
                }
            }
        } catch (IOException ignored) {
            // 客户端寻址取消或切走页面产生的连接断开属正常现象
        } catch (Throwable ignored) {
            // 保护后台线程不被单次异常中断
        }
    }

    private void serveFileThumbnail(OutputStream out, File thumb, boolean headOnly, String allowOrigin)
        throws IOException {
        if (thumb == null || !thumb.exists() || thumb.length() <= 0) {
            sendSimpleError(out, 404, "No Thumbnail", allowOrigin);
            return;
        }
        long length = thumb.length();
        sendHeaders(out, 200, "OK", "image/jpeg", length, null, "private, max-age=300", "bytes", allowOrigin);
        if (!headOnly) {
            try (FileInputStream fis = new FileInputStream(thumb)) {
                copyRange(fis, out, length);
            }
        }
        out.flush();
    }

    private void serveFolderThumbnail(
        OutputStream out,
        WallpaperFolderScanner.ScannedEntry entry,
        boolean headOnly,
        String allowOrigin
    ) throws IOException {
        File thumb = WallpaperFolderScanner.getOrCreateThumbnail(appContext, entry);
        serveFileThumbnail(out, thumb, headOnly, allowOrigin);
    }

    private void serveLocalFile(
        OutputStream out,
        File file,
        String mimeType,
        String rangeHeader,
        boolean headOnly,
        String allowOrigin
    ) throws IOException {
        if (file == null || !file.exists() || file.length() <= 0) {
            sendSimpleError(out, 404, "File Unavailable", allowOrigin);
            return;
        }
        long totalLength = file.length();
        if (rangeHeader != null) {
            long[] bounds = parseRange(rangeHeader, totalLength);
            if (bounds == null) {
                sendRangeError(out, totalLength, allowOrigin);
                return;
            }
            long start = bounds[0];
            long end = bounds[1];
            long contentLen = end - start + 1;
            String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
            sendHeaders(out, 206, "Partial Content", mimeType, contentLen, contentRange, "no-store", "bytes", allowOrigin);
            if (!headOnly) {
                try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                    raf.seek(start);
                    copyRandomAccessRange(raf, out, contentLen);
                }
            }
            out.flush();
            return;
        }
        sendHeaders(out, 200, "OK", mimeType, totalLength, null, "no-store", "bytes", allowOrigin);
        if (!headOnly) {
            try (FileInputStream fis = new FileInputStream(file)) {
                copyRange(fis, out, totalLength);
            }
        }
        out.flush();
    }

    private void serveFolderMedia(
        OutputStream out,
        WallpaperFolderScanner.ScannedEntry entry,
        String rangeHeader,
        boolean headOnly,
        String allowOrigin
    ) throws IOException {
        try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(entry.mediaUri, "r")) {
            if (afd == null) {
                sendSimpleError(out, 404, "File Unavailable", allowOrigin);
                return;
            }
            long fileTotal = afd.getLength();
            if (fileTotal < 0) {
                ParcelFileDescriptor pfd = afd.getParcelFileDescriptor();
                if (pfd != null) fileTotal = pfd.getStatSize();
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

            if (rangeHeader != null && totalLength > 0) {
                long[] bounds = parseRange(rangeHeader, totalLength);
                if (bounds == null) {
                    sendRangeError(out, totalLength, allowOrigin);
                    return;
                }
                long start = bounds[0];
                long end = bounds[1];
                long contentLen = end - start + 1;
                String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
                sendHeaders(out, 206, "Partial Content", entry.mimeType, contentLen, contentRange, "no-store", "bytes", allowOrigin);
                if (!headOnly) {
                    streamFromAfd(afd, baseSlice + start, contentLen, out);
                }
                out.flush();
                return;
            }

            String acceptRanges = totalLength > 0 ? "bytes" : "none";
            sendHeaders(out, 200, "OK", entry.mimeType, totalLength >= 0 ? totalLength : -1, null, "no-store", acceptRanges, allowOrigin);
            if (!headOnly) {
                if (totalLength >= 0) {
                    streamFromAfd(afd, baseSlice, totalLength, out);
                } else {
                    try (InputStream in = afd.createInputStream()) {
                        if (baseSlice > 0) skipFully(in, baseSlice);
                        copyAll(in, out);
                    }
                }
            }
            out.flush();
        }
    }

    private void streamFromAfd(AssetFileDescriptor afd, long start, long length, OutputStream out)
        throws IOException {
        FileInputStream fis = afd.createInputStream();
        try {
            if (start > 0) {
                boolean seeked = false;
                try {
                    FileChannel ch = fis.getChannel();
                    long base = Math.max(0L, afd.getStartOffset());
                    ch.position(base + start);
                    seeked = true;
                } catch (IOException ignored) {
                    seeked = false;
                }
                if (!seeked) skipFully(fis, start);
            }
            copyRange(fis, out, length);
        } finally {
            fis.close();
        }
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long remaining = bytes;
        byte[] discard = new byte[Math.min(COPY_BUF_SIZE, 16384)];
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

    private static void copyRange(InputStream in, OutputStream out, long length) throws IOException {
        byte[] buf = new byte[COPY_BUF_SIZE];
        long remaining = length;
        while (remaining > 0) {
            int toRead = (int) Math.min(buf.length, remaining);
            int n = in.read(buf, 0, toRead);
            if (n < 0) break;
            out.write(buf, 0, n);
            remaining -= n;
        }
    }

    private static void copyRandomAccessRange(RandomAccessFile raf, OutputStream out, long length) throws IOException {
        byte[] buf = new byte[COPY_BUF_SIZE];
        long remaining = length;
        while (remaining > 0) {
            int toRead = (int) Math.min(buf.length, remaining);
            int n = raf.read(buf, 0, toRead);
            if (n < 0) break;
            out.write(buf, 0, n);
            remaining -= n;
        }
    }

    private static void copyAll(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[COPY_BUF_SIZE];
        int n;
        while ((n = in.read(buf)) >= 0) {
            out.write(buf, 0, n);
        }
    }

    private static long[] parseRange(String header, long total) {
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

    private static String resolveAllowedOrigin(String requestOrigin) {
        if (requestOrigin != null && ORIGIN_ALLOW_PATTERN.matcher(requestOrigin.trim()).matches()) {
            return requestOrigin.trim();
        }
        return DEFAULT_ALLOWED_ORIGIN;
    }

    private boolean constantTimeTokenMatches(String supplied) {
        if (supplied == null || supplied.length() != sessionToken.length()) return false;
        return MessageDigest.isEqual(
            supplied.getBytes(StandardCharsets.US_ASCII),
            sessionToken.getBytes(StandardCharsets.US_ASCII)
        );
    }

    private static String extractQueryParam(String query, String key) {
        if (query == null || query.isEmpty()) return null;
        String prefix = key + "=";
        for (String pair : query.split("&")) {
            if (pair.startsWith(prefix)) {
                return pair.substring(prefix.length());
            }
        }
        return null;
    }

    private static void sendHeaders(
        OutputStream out,
        int code,
        String reason,
        String contentType,
        long contentLength,
        String contentRange,
        String cacheControl,
        String acceptRanges,
        String allowOrigin
    ) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        sb.append("Access-Control-Allow-Origin: ").append(allowOrigin).append("\r\n");
        sb.append("Vary: Origin\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        if (contentType != null) {
            sb.append("Content-Type: ").append(contentType).append("\r\n");
        }
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        sb.append("Accept-Ranges: ").append(acceptRanges).append("\r\n");
        if (contentRange != null) {
            sb.append("Content-Range: ").append(contentRange).append("\r\n");
        }
        if (cacheControl != null) {
            sb.append("Cache-Control: ").append(cacheControl).append("\r\n");
        }
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
    }

    private static void sendRangeError(OutputStream out, long totalLength, String allowOrigin) throws IOException {
        String errHeaders =
            "HTTP/1.1 416 Range Not Satisfiable\r\n" +
            "Access-Control-Allow-Origin: " + allowOrigin + "\r\n" +
            "Vary: Origin\r\n" +
            "Content-Range: bytes */" + totalLength + "\r\n" +
            "Content-Length: 0\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "Connection: close\r\n\r\n";
        out.write(errHeaders.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static void sendSimpleError(OutputStream out, int code, String reason, String allowOrigin)
        throws IOException {
        sendHeaders(out, code, reason, "text/plain; charset=utf-8", 0, null, "no-store", "none", allowOrigin);
        out.flush();
    }

    public synchronized void shutdown() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
                // ignore
            }
            serverSocket = null;
        }
        if (acceptThread != null) {
            acceptThread.interrupt();
            acceptThread = null;
        }
        workerPool.shutdownNow();
        folderEntries.clear();
        nativeFiles.clear();
        folderTranscodeOverrides.clear();
    }
}
