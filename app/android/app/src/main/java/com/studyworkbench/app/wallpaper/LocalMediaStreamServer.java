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
 * 仅绑定 127.0.0.1 随机端口的本地壁纸媒体流服务：
 * - 128-bit 随机会话 Token（常量时间校验）；
 * - 仅查扫描白名单 ID（^[0-9a-f]{20}$），绝不接受文件路径或任意 content:// URI；
 * - 完整支持 HTTP 206 Partial Content 字节跳跃，确保 moov 在尾部的 MP4 视频正常循环播放；
 * - 退出/销毁时完整关闭 ServerSocket 与定长线程池。
 */
public final class LocalMediaStreamServer {
    private static final Pattern ROUTE_PATTERN = Pattern.compile("^/(media|thumb)/([0-9a-f]{20})$");
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=(\\d*)-(\\d*)$");
    private static final int COPY_BUF_SIZE = 64 * 1024;
    private static final String ALLOWED_ORIGIN = "https://localhost";

    private final Context appContext;
    private final String sessionToken;
    private final ConcurrentHashMap<String, WallpaperFolderScanner.ScannedEntry> entries = new ConcurrentHashMap<>();
    private final ExecutorService workerPool;
    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running = false;
    private int port = -1;

    public LocalMediaStreamServer(Context context) {
        this.appContext = context.getApplicationContext();
        this.sessionToken = generateTokenHex();
        this.workerPool = Executors.newFixedThreadPool(4, r -> {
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
        serverSocket = new ServerSocket(0, 16, InetAddress.getLoopbackAddress());
        port = serverSocket.getLocalPort();
        running = true;
        acceptThread = new Thread(this::acceptLoop, "swb-wp-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public void replaceEntries(Collection<WallpaperFolderScanner.ScannedEntry> newEntries) {
        entries.clear();
        for (WallpaperFolderScanner.ScannedEntry e : newEntries) {
            entries.put(e.id, e);
        }
    }

    public String buildMediaUrl(String id) {
        return "http://127.0.0.1:" + port + "/media/" + id + "?token=" + sessionToken;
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
                sendSimpleError(out, 400, "Bad Request");
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            String target = parts[1];

            String rangeHeader = null;
            String line;
            int headerCount = 0;
            while ((line = reader.readLine()) != null && !line.isEmpty() && headerCount++ < 64) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String name = line.substring(0, colon).trim().toLowerCase(Locale.US);
                    if ("range".equals(name)) {
                        rangeHeader = line.substring(colon + 1).trim();
                    }
                }
            }

            if ("OPTIONS".equals(method)) {
                sendHeaders(out, 204, "No Content", null, 0, null, null);
                out.flush();
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendSimpleError(out, 405, "Method Not Allowed");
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
                sendSimpleError(out, 403, "Forbidden");
                return;
            }

            Matcher routeMatcher = ROUTE_PATTERN.matcher(path);
            if (!routeMatcher.matches()) {
                sendSimpleError(out, 404, "Not Found");
                return;
            }
            String kind = routeMatcher.group(1);
            String id = routeMatcher.group(2);
            WallpaperFolderScanner.ScannedEntry entry = entries.get(id);
            if (entry == null) {
                sendSimpleError(out, 404, "Not Found");
                return;
            }

            if ("thumb".equals(kind)) {
                serveThumbnail(out, entry, headOnly);
            } else {
                serveMedia(out, entry, rangeHeader, headOnly);
            }
        } catch (IOException ignored) {
            // 客户端寻址切换或中断连接属正常现象
        } catch (Exception ignored) {
            // 保护后台线程不被单个异常请求中断
        }
    }

    private void serveThumbnail(OutputStream out, WallpaperFolderScanner.ScannedEntry entry, boolean headOnly)
        throws IOException {
        File thumb = WallpaperFolderScanner.getOrCreateThumbnail(appContext, entry);
        if (thumb == null || !thumb.exists() || thumb.length() <= 0) {
            sendSimpleError(out, 404, "No Thumbnail");
            return;
        }
        long length = thumb.length();
        sendHeaders(out, 200, "OK", "image/jpeg", length, null, "private, max-age=300");
        if (!headOnly) {
            try (FileInputStream fis = new FileInputStream(thumb)) {
                copyRange(fis, out, length);
            }
        }
        out.flush();
    }

    private void serveMedia(
        OutputStream out,
        WallpaperFolderScanner.ScannedEntry entry,
        String rangeHeader,
        boolean headOnly
    ) throws IOException {
        try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(entry.mediaUri, "r")) {
            if (afd == null) {
                sendSimpleError(out, 404, "File Unavailable");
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
                    String errHeaders =
                        "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                        "Content-Range: bytes */" + totalLength + "\r\n" +
                        "Content-Length: 0\r\n" +
                        "X-Content-Type-Options: nosniff\r\n" +
                        "Connection: close\r\n\r\n";
                    out.write(errHeaders.getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    return;
                }
                long start = bounds[0];
                long end = bounds[1];
                long contentLen = end - start + 1;
                String contentRange = "bytes " + start + "-" + end + "/" + totalLength;
                sendHeaders(out, 206, "Partial Content", entry.mimeType, contentLen, contentRange, "no-store");
                if (!headOnly) {
                    streamFromAfd(afd, baseSlice + start, contentLen, out);
                }
                out.flush();
                return;
            }

            sendHeaders(out, 200, "OK", entry.mimeType, totalLength >= 0 ? totalLength : -1, null, "no-store");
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
                if (!seeked) {
                    skipFully(fis, start);
                }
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
        String cacheControl
    ) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        sb.append("Access-Control-Allow-Origin: ").append(ALLOWED_ORIGIN).append("\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        if (contentType != null) {
            sb.append("Content-Type: ").append(contentType).append("\r\n");
        }
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        sb.append("Accept-Ranges: bytes\r\n");
        if (contentRange != null) {
            sb.append("Content-Range: ").append(contentRange).append("\r\n");
        }
        if (cacheControl != null) {
            sb.append("Cache-Control: ").append(cacheControl).append("\r\n");
        }
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
    }

    private static void sendSimpleError(OutputStream out, int code, String reason) throws IOException {
        sendHeaders(out, code, reason, "text/plain; charset=utf-8", 0, null, "no-store");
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
        entries.clear();
    }
}
