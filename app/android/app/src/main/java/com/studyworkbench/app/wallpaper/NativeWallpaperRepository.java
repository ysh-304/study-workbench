package com.studyworkbench.app.wallpaper;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

/**
 * Android 端私有壁纸资产与转码缓存仓库：
 * - filesDir/wallpapers/：原生本地导入的壁纸实体、缩略图与原子索引 index.json（彻底绕开 IndexedDB 大 Blob）；
 * - filesDir/wallpaper_transcode_cache/：文件夹 / .mpkg 条目的转码缓存 MP4（LRU 上限 512 MB / 24 个文件）；
 * - 全部路径通过 getCanonicalPath() 强校验防越界。
 */
public final class NativeWallpaperRepository {
    private static final String DIR_WALLPAPERS = "wallpapers";
    private static final String DIR_TRANSCODE_CACHE = "wallpaper_transcode_cache";
    private static final String DIR_THUMBS_CACHE = "wp_thumbs";
    private static final String INDEX_FILE_NAME = "index.json";

    public static final long MAX_CACHE_BYTES = 512L * 1024L * 1024L;
    public static final int MAX_CACHE_FILES = 24;

    private final Context appContext;
    private final SecureRandom random = new SecureRandom();
    private final Object indexLock = new Object();

    public NativeWallpaperRepository(Context context) {
        this.appContext = context.getApplicationContext();
    }

    public static final class NativeWallpaperRecord {
        public final String id;
        public final String title;
        public final String mediaKind;      // "image" | "video"
        public final String originTag;      // "mpkg-video"|"mpkg-gif"|"mpkg-image"|"local-video"|"local-gif"|"local-image"
        public final String mimeType;
        public final String fileName;
        public final String thumbFileName;  // 可为空串
        public final long sizeBytes;
        public final boolean optimized;
        public final long createdAt;

        public NativeWallpaperRecord(
            String id,
            String title,
            String mediaKind,
            String originTag,
            String mimeType,
            String fileName,
            String thumbFileName,
            long sizeBytes,
            boolean optimized,
            long createdAt
        ) {
            this.id = id;
            this.title = title;
            this.mediaKind = mediaKind;
            this.originTag = originTag;
            this.mimeType = mimeType;
            this.fileName = fileName;
            this.thumbFileName = thumbFileName != null ? thumbFileName : "";
            this.sizeBytes = Math.max(0L, sizeBytes);
            this.optimized = optimized;
            this.createdAt = createdAt;
        }
    }

    public static final class StorageSummary {
        public final long bytes;
        public final int nativeCount;
        public final int cacheCount;

        public StorageSummary(long bytes, int nativeCount, int cacheCount) {
            this.bytes = bytes;
            this.nativeCount = nativeCount;
            this.cacheCount = cacheCount;
        }
    }

    public String newNativeId() {
        byte[] buf = new byte[8];
        random.nextBytes(buf);
        StringBuilder sb = new StringBuilder(19);
        sb.append("nw_");
        for (byte b : buf) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    public File getWallpapersDir() {
        File dir = new File(appContext.getFilesDir(), DIR_WALLPAPERS);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public File getTranscodeCacheDir() {
        File dir = new File(appContext.getFilesDir(), DIR_TRANSCODE_CACHE);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public File getThumbsCacheDir() {
        File dir = new File(appContext.getCacheDir(), DIR_THUMBS_CACHE);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public File createTempFile(File dir, String prefix, String ext) throws IOException {
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("无法创建私有临时目录");
        }
        String safeExt = ext.startsWith(".") ? ext : "." + ext;
        byte[] b = new byte[4];
        random.nextBytes(b);
        StringBuilder tag = new StringBuilder();
        for (byte x : b) tag.append(String.format(Locale.US, "%02x", x));
        return resolveSafeChild(dir, prefix + "_" + tag + safeExt);
    }

    public static File resolveSafeChild(File rootDir, String childName) throws IOException {
        if (childName == null || childName.trim().isEmpty()
            || childName.contains("/") || childName.contains("\\") || childName.contains("..")) {
            throw new IOException("非法文件名");
        }
        File rootCanon = rootDir.getCanonicalFile();
        File target = new File(rootCanon, childName).getCanonicalFile();
        String rootPath = rootCanon.getPath();
        String targetPath = target.getPath();
        if (!targetPath.startsWith(rootPath + File.separator) && !targetPath.equals(rootPath)) {
            throw new IOException("路径越界");
        }
        return target;
    }

    public List<NativeWallpaperRecord> listRecords() {
        synchronized (indexLock) {
            List<NativeWallpaperRecord> raw = loadIndexLocked();
            List<NativeWallpaperRecord> valid = new ArrayList<>(raw.size());
            boolean dirty = false;
            File wpDir = getWallpapersDir();
            for (NativeWallpaperRecord r : raw) {
                try {
                    File media = resolveSafeChild(wpDir, r.fileName);
                    if (media.exists() && media.isFile() && media.length() > 0) {
                        valid.add(r);
                    } else {
                        dirty = true;
                    }
                } catch (IOException e) {
                    dirty = true;
                }
            }
            if (dirty) {
                saveIndexLocked(valid);
            }
            valid.sort(Comparator.comparingLong((NativeWallpaperRecord r) -> r.createdAt).reversed());
            return valid;
        }
    }

    public NativeWallpaperRecord findRecord(String id) {
        if (id == null || id.isEmpty()) return null;
        synchronized (indexLock) {
            for (NativeWallpaperRecord r : loadIndexLocked()) {
                if (id.equals(r.id)) return r;
            }
        }
        return null;
    }

    public void saveRecord(NativeWallpaperRecord record) {
        synchronized (indexLock) {
            List<NativeWallpaperRecord> list = loadIndexLocked();
            list.removeIf(r -> record.id.equals(r.id));
            list.add(0, record);
            saveIndexLocked(list);
        }
    }

    public NativeWallpaperRecord deleteRecord(String id) {
        if (id == null || id.isEmpty()) return null;
        NativeWallpaperRecord removed = null;
        synchronized (indexLock) {
            List<NativeWallpaperRecord> list = loadIndexLocked();
            Iterator<NativeWallpaperRecord> it = list.iterator();
            while (it.hasNext()) {
                NativeWallpaperRecord r = it.next();
                if (id.equals(r.id)) {
                    removed = r;
                    it.remove();
                    break;
                }
            }
            if (removed != null) {
                saveIndexLocked(list);
            }
        }
        if (removed != null) {
            deleteQuietly(getMediaFile(removed));
            deleteQuietly(getThumbFile(removed));
            deleteTranscodedCacheFiles(id);
            deleteQuietly(new File(getThumbsCacheDir(), id + ".jpg"));
        }
        return removed;
    }

    public File getMediaFile(NativeWallpaperRecord record) {
        if (record == null || record.fileName.isEmpty()) return null;
        try {
            return resolveSafeChild(getWallpapersDir(), record.fileName);
        } catch (IOException e) {
            return null;
        }
    }

    public File getThumbFile(NativeWallpaperRecord record) {
        if (record == null || record.thumbFileName.isEmpty()) return null;
        try {
            File f = resolveSafeChild(getWallpapersDir(), record.thumbFileName);
            return (f.exists() && f.isFile() && f.length() > 0) ? f : null;
        } catch (IOException e) {
            return null;
        }
    }

    public static String mimeForFile(File file) {
        if (file == null) return "video/mp4";
        String lower = file.getName().toLowerCase(Locale.US);
        return lower.endsWith(".webm") ? "video/webm" : "video/mp4";
    }

    public File getTranscodedCacheFile(String sourceId) {
        if (sourceId == null || !sourceId.matches("^[a-z0-9_]{12,32}$")) return null;
        File webm = getTranscodedCacheFile(sourceId, "webm");
        File mp4 = getTranscodedCacheFile(sourceId, "mp4");
        if (webm != null && mp4 != null) {
            return webm.lastModified() >= mp4.lastModified() ? webm : mp4;
        }
        return webm != null ? webm : mp4;
    }

    public File getTranscodedCacheFile(String sourceId, String targetFormat) {
        if (sourceId == null || !sourceId.matches("^[a-z0-9_]{12,32}$")) return null;
        String ext = "webm".equalsIgnoreCase(targetFormat) ? ".webm" : ".mp4";
        try {
            File f = resolveSafeChild(getTranscodeCacheDir(), sourceId + ext);
            if (f.exists() && f.isFile() && f.length() > 0) {
                //noinspection ResultOfMethodCallIgnored
                f.setLastModified(System.currentTimeMillis());
                return f;
            }
            return null;
        } catch (IOException e) {
            return null;
        }
    }

    public void deleteTranscodedCacheFiles(String sourceId) {
        if (sourceId == null || !sourceId.matches("^[a-z0-9_]{12,32}$")) return;
        try {
            deleteQuietly(resolveSafeChild(getTranscodeCacheDir(), sourceId + ".mp4"));
            deleteQuietly(resolveSafeChild(getTranscodeCacheDir(), sourceId + ".webm"));
        } catch (IOException ignored) {
            // ignore
        }
    }

    public File commitTranscodedCacheFile(String sourceId, File tmpFile) throws IOException {
        return commitTranscodedCacheFile(sourceId, tmpFile, "mp4");
    }

    public File commitTranscodedCacheFile(String sourceId, File tmpFile, String targetFormat) throws IOException {
        if (sourceId == null || !sourceId.matches("^[a-z0-9_]{12,32}$")) {
            throw new IOException("非法缓存 ID");
        }
        String ext = "webm".equalsIgnoreCase(targetFormat) ? ".webm" : ".mp4";
        deleteTranscodedCacheFiles(sourceId);
        File target = resolveSafeChild(getTranscodeCacheDir(), sourceId + ext);
        if (!tmpFile.renameTo(target)) {
            throw new IOException("转码缓存落盘失败");
        }
        //noinspection ResultOfMethodCallIgnored
        target.setLastModified(System.currentTimeMillis());
        pruneTranscodeCache();
        return target;
    }

    public void pruneTranscodeCache() {
        File dir = getTranscodeCacheDir();
        File[] files = dir.listFiles((d, name) -> name.endsWith(".mp4") || name.endsWith(".webm"));
        if (files == null || files.length == 0) return;

        long totalBytes = 0L;
        for (File f : files) totalBytes += f.length();
        if (files.length <= MAX_CACHE_FILES && totalBytes <= MAX_CACHE_BYTES) return;

        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        int remainingCount = files.length;
        for (File f : files) {
            if (remainingCount <= MAX_CACHE_FILES && totalBytes <= MAX_CACHE_BYTES) break;
            long len = f.length();
            if (f.delete()) {
                totalBytes -= len;
                remainingCount--;
            }
        }
    }

    public StorageSummary computeStorageStats() {
        File wpDir = getWallpapersDir();
        File cacheDir = getTranscodeCacheDir();
        File thumbDir = getThumbsCacheDir();

        long bytes = 0L;
        File[] wpFiles = wpDir.listFiles();
        if (wpFiles != null) {
            for (File f : wpFiles) {
                if (f.isFile() && !INDEX_FILE_NAME.equals(f.getName())) {
                    bytes += f.length();
                }
            }
        }

        int cacheCount = 0;
        File[] cacheFiles = cacheDir.listFiles();
        if (cacheFiles != null) {
            for (File f : cacheFiles) {
                if (f.isFile() && (f.getName().endsWith(".mp4") || f.getName().endsWith(".webm"))) {
                    bytes += f.length();
                    cacheCount++;
                }
            }
        }

        File[] thumbFiles = thumbDir.listFiles();
        if (thumbFiles != null) {
            for (File f : thumbFiles) {
                if (f.isFile()) bytes += f.length();
            }
        }

        int nativeCount = listRecords().size();
        return new StorageSummary(bytes, nativeCount, cacheCount);
    }

    private List<NativeWallpaperRecord> loadIndexLocked() {
        List<NativeWallpaperRecord> list = new ArrayList<>();
        File file = new File(getWallpapersDir(), INDEX_FILE_NAME);
        if (!file.exists() || !file.isFile()) return list;
        try (FileInputStream fis = new FileInputStream(file)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            int total = 0;
            while ((n = fis.read(buf)) != -1) {
                total += n;
                if (total > 2 * 1024 * 1024) return list;
                bos.write(buf, 0, n);
            }
            JSONArray arr = new JSONArray(new String(bos.toByteArray(), StandardCharsets.UTF_8));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                String fileName = o.optString("fileName", "");
                if (id.isEmpty() || fileName.isEmpty()) continue;
                list.add(new NativeWallpaperRecord(
                    id,
                    o.optString("title", "自定义壁纸"),
                    o.optString("mediaKind", "image"),
                    o.optString("originTag", "local-image"),
                    o.optString("mimeType", "application/octet-stream"),
                    fileName,
                    o.optString("thumbFileName", ""),
                    o.optLong("sizeBytes", 0L),
                    o.optBoolean("optimized", false),
                    o.optLong("createdAt", 0L)
                ));
            }
        } catch (Exception ignored) {
            // 索引损坏时返回空列表避免启动崩溃
        }
        return list;
    }

    private void saveIndexLocked(List<NativeWallpaperRecord> list) {
        JSONArray arr = new JSONArray();
        for (NativeWallpaperRecord r : list) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", r.id);
                o.put("title", r.title);
                o.put("mediaKind", r.mediaKind);
                o.put("originTag", r.originTag);
                o.put("mimeType", r.mimeType);
                o.put("fileName", r.fileName);
                o.put("thumbFileName", r.thumbFileName);
                o.put("sizeBytes", r.sizeBytes);
                o.put("optimized", r.optimized);
                o.put("createdAt", r.createdAt);
                arr.put(o);
            } catch (Exception ignored) {
                // ignore
            }
        }
        File dir = getWallpapersDir();
        File target = new File(dir, INDEX_FILE_NAME);
        File tmp = new File(dir, INDEX_FILE_NAME + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Exception e) {
            deleteQuietly(tmp);
            return;
        }
        if (target.exists()) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        }
        if (!tmp.renameTo(target)) {
            deleteQuietly(tmp);
        }
    }

    public static void deleteQuietly(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }
}
