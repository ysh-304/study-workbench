package com.studyworkbench.app.music;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.util.Base64;
import com.studyworkbench.app.music.MusicTrackModel.MusicTrack;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 音频元数据抽取、内嵌封面下采样缓存与原子 JSON 持久化工具。
 */
final class MusicMetadataStore {
    private static final int MAX_COVERS = 300;
    private static final int COVER_DIM = 144;

    private final Context appContext;
    final File coverDir;
    private final File metaCacheFile;

    MusicMetadataStore(Context context, File musicDir, File coverDir) {
        this.appContext = context.getApplicationContext();
        this.coverDir = coverDir;
        this.metaCacheFile = new File(musicDir, "meta_cache.json");
    }

    static Bitmap loadCoverBitmap(Context context, String coverFileName) {
        if (coverFileName == null || coverFileName.isEmpty()) return null;
        if (coverFileName.contains("/") || coverFileName.contains("\\") || coverFileName.contains("..")) return null;
        try {
            File f = new File(new File(context.getApplicationContext().getFilesDir(), "music_covers"), coverFileName);
            if (!f.exists() || !f.isFile()) return null;
            return BitmapFactory.decodeFile(f.getAbsolutePath());
        } catch (Throwable t) {
            return null;
        }
    }

    MusicTrack extractTrackMeta(
        String id, Uri uri, String displayName, String source, String folderId,
        long sizeBytes, Map<String, JSONObject> metaCache
    ) {
        return extractTrackMeta(id, uri, displayName, source, folderId, sizeBytes, "", metaCache);
    }

    MusicTrack extractTrackMeta(
        String id, Uri uri, String displayName, String source, String folderId,
        long sizeBytes, String lrcUri, Map<String, JSONObject> metaCache
    ) {
        String safeLrcUri = lrcUri != null ? lrcUri : "";
        String cacheKey = id + "|" + sizeBytes;
        if (metaCache != null && metaCache.containsKey(cacheKey)) {
            JSONObject cached = metaCache.get(cacheKey);
            String coverFile = cached.optString("coverFileName", "");
            return new MusicTrack(
                id, cached.optString("title", "未知曲目"), cached.optString("artist", ""),
                cached.optString("album", ""), cached.optLong("durationMs", 0L), uri.toString(),
                source, folderId, readCoverDataUrl(coverFile), coverFile, sizeBytes, safeLrcUri
            );
        }

        String[] fallback = MusicTrackModel.parseArtistTitleFromFilename(displayName);
        String artist = fallback[0];
        String title = fallback[1];
        String album = "";
        long durationMs = 0L;
        String coverFileName = "";
        String coverDataUrl = "";

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            if ("file".equals(uri.getScheme())) mmr.setDataSource(uri.getPath());
            else mmr.setDataSource(appContext, uri);
            String mTitle = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String mArtist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            String mAlbum = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String mDur = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (mTitle != null && !mTitle.trim().isEmpty()) title = mTitle.trim();
            if (mArtist != null && !mArtist.trim().isEmpty()) artist = mArtist.trim();
            if (mAlbum != null && !mAlbum.trim().isEmpty()) album = mAlbum.trim();
            if (mDur != null) {
                try { durationMs = Math.max(0L, Long.parseLong(mDur.trim())); } catch (Throwable ignored) {}
            }
            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null && pic.length > 0) {
                String saved = saveCompressedCover(id, pic);
                if (!saved.isEmpty()) {
                    coverFileName = saved;
                    coverDataUrl = readCoverDataUrl(saved);
                }
            }
        } catch (Throwable ignored) {
            // 损坏音频降级为文件名显示
        } finally {
            try { mmr.release(); } catch (Throwable ignored) {}
        }

        if (metaCache != null) {
            JSONObject obj = new JSONObject();
            try {
                obj.put("title", title); obj.put("artist", artist); obj.put("album", album);
                obj.put("durationMs", durationMs); obj.put("coverFileName", coverFileName);
            } catch (Throwable ignored) {}
            metaCache.put(cacheKey, obj);
        }
        return new MusicTrack(id, title, artist, album, durationMs, uri.toString(), source, folderId, coverDataUrl, coverFileName, sizeBytes, safeLrcUri);
    }

    String saveCompressedCover(String id, byte[] rawBytes) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);
            int sample = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / sample > COVER_DIM * 2) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            Bitmap decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
            if (decoded == null) return "";
            int w = decoded.getWidth(), h = decoded.getHeight();
            float scale = Math.min(1f, (float) COVER_DIM / Math.max(w, h));
            Bitmap scaled = scale < 1f
                ? Bitmap.createScaledBitmap(decoded, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true)
                : decoded;
            String fileName = id + ".jpg";
            File out = new File(coverDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(out)) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 72, fos);
            }
            if (scaled != decoded) scaled.recycle();
            decoded.recycle();
            return fileName;
        } catch (Throwable t) {
            return "";
        }
    }

    String readCoverDataUrl(String fileName) {
        if (fileName == null || fileName.isEmpty()) return "";
        try {
            File f = new File(coverDir, fileName);
            if (!f.exists() || f.length() <= 0L || f.length() > 128 * 1024L) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(readAllBytes(f), Base64.NO_WRAP);
        } catch (Throwable t) {
            return "";
        }
    }

    void deleteCover(String fileName) {
        if (fileName == null || fileName.isEmpty()) return;
        File cf = new File(coverDir, fileName);
        if (cf.exists()) cf.delete();
    }

    void pruneCoverCache() {
        try {
            File[] files = coverDir.listFiles();
            if (files == null || files.length <= MAX_COVERS) return;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            for (int i = 0; i < files.length - MAX_COVERS; i++) files[i].delete();
        } catch (Throwable ignored) {}
    }

    Map<String, JSONObject> loadMetaCache() {
        Map<String, JSONObject> map = new HashMap<>();
        if (!metaCacheFile.exists()) return map;
        try {
            JSONObject root = new JSONObject(new String(readAllBytes(metaCacheFile), StandardCharsets.UTF_8));
            JSONArray names = root.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    String k = names.optString(i, "");
                    JSONObject v = root.optJSONObject(k);
                    if (!k.isEmpty() && v != null) map.put(k, v);
                }
            }
        } catch (Throwable ignored) {}
        return map;
    }

    void saveMetaCache(Map<String, JSONObject> map) {
        JSONObject root = new JSONObject();
        int count = 0;
        for (Map.Entry<String, JSONObject> e : map.entrySet()) {
            if (count++ >= 600) break;
            try { root.put(e.getKey(), e.getValue()); } catch (Throwable ignored) {}
        }
        writeAtomic(metaCacheFile, root.toString());
    }

    static void writeAtomic(File target, String content) {
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        } catch (Throwable t) {
            tmp.delete();
            return;
        }
        if (target.exists()) target.delete();
        tmp.renameTo(target);
    }

    static byte[] readAllBytes(File f) throws Exception {
        try (FileInputStream fis = new FileInputStream(f); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) >= 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        }
    }
}
