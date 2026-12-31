package com.studyworkbench.app.music;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.studyworkbench.app.music.MusicTrackModel.MusicFolderBinding;
import com.studyworkbench.app.music.MusicTrackModel.MusicTrack;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 本地音乐曲库管理器：
 * - SAF 目录绑定（深度 3 层、总曲目上限 300，零复制持久化 URI）
 * - 单文件导入存 filesDir/music/（原子 index.json）
 */
final class MusicLibraryManager {
    static final String PREFS_MUSIC = "study_workbench_music";
    private static final String KEY_BINDINGS = "folder_bindings";
    private static final int MAX_DEPTH = 3;
    private static final int MAX_TRACKS = 300;
    private static final long MIN_FREE_BYTES = 50L * 1024L * 1024L;

    private final Context appContext;
    private final File musicDir;
    private final File lyricsDir;
    private final File indexFile;
    private final MusicMetadataStore metaStore;
    private List<MusicTrack> lastTracks = new ArrayList<>();

    MusicLibraryManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.musicDir = new File(appContext.getFilesDir(), "music");
        File coverDir = new File(appContext.getFilesDir(), "music_covers");
        this.lyricsDir = new File(appContext.getFilesDir(), "music_lyrics");
        this.indexFile = new File(musicDir, "index.json");
        ensureDirs(coverDir);
        this.metaStore = new MusicMetadataStore(appContext, musicDir, coverDir);
    }

    private void ensureDirs(File coverDir) {
        if (!musicDir.exists()) musicDir.mkdirs();
        if (!coverDir.exists()) coverDir.mkdirs();
        if (!lyricsDir.exists()) lyricsDir.mkdirs();
    }

    private SharedPreferences prefs() {
        return appContext.getSharedPreferences(PREFS_MUSIC, Context.MODE_PRIVATE);
    }

    synchronized List<MusicTrack> getCachedTracks() {
        return new ArrayList<>(lastTracks);
    }

    static Bitmap loadCoverBitmap(Context context, String coverFileName) {
        return MusicMetadataStore.loadCoverBitmap(context, coverFileName);
    }

    JSObject addFolderAndScan(Uri treeUri) {
        String uriStr = treeUri.toString();
        String folderId = MusicTrackModel.stableHash(uriStr, 12);
        String name = resolveFolderName(treeUri);
        List<MusicFolderBinding> bindings = loadBindings();
        bindings.removeIf(b -> b.folderId.equals(folderId));
        bindings.add(0, new MusicFolderBinding(folderId, uriStr, name, 0, System.currentTimeMillis()));
        saveBindings(bindings);
        JSObject payload = scanAndBuildPayload(bindings);
        payload.put("cancelled", false);
        payload.put("addedFolderId", folderId);
        return payload;
    }

    JSObject refreshFolders() {
        return scanAndBuildPayload(loadBindings());
    }

    JSObject removeFolder(String folderId) {
        List<MusicFolderBinding> bindings = loadBindings();
        MusicFolderBinding target = null;
        for (MusicFolderBinding b : bindings) {
            if (b.folderId.equals(folderId)) { target = b; break; }
        }
        if (target != null) {
            bindings.remove(target);
            saveBindings(bindings);
            try {
                appContext.getContentResolver().releasePersistableUriPermission(
                    Uri.parse(target.treeUri), Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (Throwable ignored) {}
        }
        return scanAndBuildPayload(bindings);
    }

    JSObject listLibrary() {
        return scanAndBuildPayload(loadBindings());
    }

    JSObject importAudioUri(Uri uri) throws Exception {
        ensureDirs(metaStore.coverDir);
        MetaProbe meta = queryOpenableMeta(uri);
        ensureDiskSpace(meta.sizeBytes);
        String ext = MusicTrackModel.extractSafeAudioExt(meta.displayName, meta.mimeType);
        String id = "mi_" + MusicTrackModel.stableHash(uri.toString() + ":" + System.currentTimeMillis(), 12);
        File dst = new File(musicDir, id + ext);
        File tmp = new File(musicDir, id + ext + ".tmp");
        try {
            copyUriToFile(uri, tmp);
            if (!tmp.exists() || tmp.length() == 0L) throw new IllegalStateException("音频文件为空或读取失败");
            if (dst.exists()) dst.delete();
            if (!tmp.renameTo(dst)) throw new IllegalStateException("写入私有音乐目录失败");
        } finally {
            if (tmp.exists()) tmp.delete();
        }

        MusicTrack track = metaStore.extractTrackMeta(id, Uri.fromFile(dst), meta.displayName, "imported", "", dst.length(), null);
        List<MusicTrack> imported = loadImportedTracks();
        imported.removeIf(t -> t.id.equals(id));
        imported.add(0, track);
        saveImportedTracks(imported);

        JSObject payload = scanAndBuildPayload(loadBindings());
        payload.put("cancelled", false);
        payload.put("item", track.toJSObject());
        return payload;
    }

    JSObject deleteImportedTrack(String id) {
        if (id == null || id.isEmpty()) return listLibrary();
        List<MusicTrack> imported = loadImportedTracks();
        MusicTrack removed = null;
        for (MusicTrack t : imported) {
            if (t.id.equals(id)) { removed = t; break; }
        }
        if (removed != null) {
            imported.remove(removed);
            saveImportedTracks(imported);
            try {
                String path = Uri.parse(removed.uri).getPath();
                File f = path != null ? new File(path) : null;
                if (f != null && f.exists() && musicDir.equals(f.getParentFile())) f.delete();
            } catch (Throwable ignored) {}
            metaStore.deleteCover(removed.coverFileName);
            deleteLyricsFiles(removed.id);
        }
        return scanAndBuildPayload(loadBindings());
    }

    JSObject getTrackLyrics(String trackId) {
        MusicTrack target = null;
        synchronized (this) {
            for (MusicTrack t : lastTracks) {
                if (t.id.equals(trackId)) { target = t; break; }
            }
        }
        AudioEmbeddedLyricsReader.ResolvedLyrics res =
            AudioEmbeddedLyricsReader.resolveLocalTrackLyrics(appContext, target, lyricsDir);
        JSObject ret = new JSObject();
        ret.put("found", res.found);
        ret.put("source", res.source);
        ret.put("rawLyrics", res.rawLyrics);
        return ret;
    }

    JSObject importLyricsForTrack(String trackId, Uri lrcUri) throws Exception {
        if (trackId == null || trackId.trim().isEmpty()) throw new IllegalArgumentException("未选中曲目");
        ensureDirs(metaStore.coverDir);
        MetaProbe meta = queryOpenableMeta(lrcUri);
        String ext = MusicTrackModel.extensionOf(meta.displayName);
        if (!ext.isEmpty() && !"lrc".equals(ext) && !"txt".equals(ext)) {
            throw new IllegalArgumentException("仅支持导入 .lrc 或 .txt 歌词文件");
        }
        String text;
        try (InputStream in = appContext.getContentResolver().openInputStream(lrcUri)) {
            if (in == null) throw new IllegalStateException("无法打开所选歌词文件");
            text = AudioEmbeddedLyricsReader.decodeLyricsBytes(
                AudioEmbeddedLyricsReader.readBoundedBytes(in, AudioEmbeddedLyricsReader.MAX_LYRICS_BYTES)
            );
        }
        if (text.isEmpty()) throw new IllegalStateException("歌词文件内容为空");
        File out = new File(lyricsDir, safeTrackFileId(trackId) + ".lrc");
        MusicMetadataStore.writeAtomic(out, text);
        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("found", true);
        ret.put("source", "local-lrc");
        ret.put("rawLyrics", text);
        return ret;
    }

    private void deleteLyricsFiles(String trackId) {
        if (trackId == null || trackId.isEmpty()) return;
        String safeId = safeTrackFileId(trackId);
        File manual = new File(lyricsDir, safeId + ".lrc");
        if (manual.exists()) manual.delete();
        File emb = new File(lyricsDir, "emb_" + safeId + ".lrc");
        if (emb.exists()) emb.delete();
    }

    private static String safeTrackFileId(String id) {
        return id.replaceAll("[^a-zA-Z0-9_\\-]", "_");
    }

    private JSObject scanAndBuildPayload(List<MusicFolderBinding> bindings) {
        ensureDirs(metaStore.coverDir);
        Map<String, JSONObject> metaCache = metaStore.loadMetaCache();
        List<MusicTrack> tracks = new ArrayList<>(loadImportedTracks());
        List<MusicFolderBinding> validBindings = new ArrayList<>();
        boolean bindingsChanged = false;
        long now = System.currentTimeMillis();

        for (MusicFolderBinding b : bindings) {
            try {
                Uri treeUri = Uri.parse(b.treeUri);
                int remaining = MAX_TRACKS - tracks.size();
                if (remaining <= 0) { validBindings.add(b); continue; }
                List<MusicTrack> found = new ArrayList<>();
                scanTreeRecursive(treeUri, DocumentsContract.getTreeDocumentId(treeUri), b.folderId, 0, remaining, metaCache, found);
                b.itemCount = found.size();
                b.lastScannedAt = now;
                tracks.addAll(found);
                validBindings.add(b);
                bindingsChanged = true;
            } catch (Throwable ignored) {
                bindingsChanged = true;
            }
        }

        if (bindingsChanged) saveBindings(validBindings);
        metaStore.saveMetaCache(metaCache);
        metaStore.pruneCoverCache();
        synchronized (this) { lastTracks = new ArrayList<>(tracks); }

        JSArray bindArr = new JSArray();
        for (MusicFolderBinding b : validBindings) bindArr.put(b.toJSObject());
        JSArray trackArr = new JSArray();
        for (MusicTrack t : tracks) trackArr.put(t.toJSObject());

        JSObject ret = new JSObject();
        ret.put("bindings", bindArr);
        ret.put("tracks", trackArr);
        return ret;
    }

    private void scanTreeRecursive(
        Uri treeUri, String parentDocId, String folderId, int depth,
        int limit, Map<String, JSONObject> metaCache, List<MusicTrack> out
    ) {
        if (depth > MAX_DEPTH || out.size() >= limit) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };
        List<String[]> audioRows = new ArrayList<>();
        List<long[]> audioSizes = new ArrayList<>();
        List<String> subDirIds = new ArrayList<>();
        Map<String, String> lrcUriByStem = new HashMap<>();
        try (Cursor c = appContext.getContentResolver().query(childrenUri, proj, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String docId = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                long size = c.isNull(3) ? 0L : c.getLong(3);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    subDirIds.add(docId);
                    continue;
                }
                if ("lrc".equals(MusicTrackModel.extensionOf(name))) {
                    String stem = MusicTrackModel.stripAudioExtension(name).toLowerCase(Locale.ROOT);
                    if (!stem.isEmpty()) {
                        lrcUriByStem.put(stem, DocumentsContract.buildDocumentUriUsingTree(treeUri, docId).toString());
                    }
                    continue;
                }
                if (MusicTrackModel.isSupportedAudioFile(name, mime)) {
                    audioRows.add(new String[]{docId, name});
                    audioSizes.add(new long[]{size});
                }
            }
        } catch (Throwable ignored) {}

        for (int i = 0; i < audioRows.size() && out.size() < limit; i++) {
            String docId = audioRows.get(i)[0];
            String name = audioRows.get(i)[1];
            long size = audioSizes.get(i)[0];
            String stem = MusicTrackModel.stripAudioExtension(name).toLowerCase(Locale.ROOT);
            String lrcUri = lrcUriByStem.get(stem);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            String id = "mf_" + MusicTrackModel.stableHash(folderId + "|" + docId, 12);
            out.add(metaStore.extractTrackMeta(id, docUri, name, "folder", folderId, size, lrcUri, metaCache));
        }
        for (String subId : subDirIds) {
            if (out.size() >= limit) break;
            scanTreeRecursive(treeUri, subId, folderId, depth + 1, limit, metaCache, out);
        }
    }

    private String resolveFolderName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            try (Cursor c = appContext.getContentResolver().query(docUri, new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    String n = c.getString(0);
                    if (n != null && !n.trim().isEmpty()) return n.trim();
                }
            }
            int colon = docId.lastIndexOf(':');
            if (colon >= 0 && colon + 1 < docId.length()) {
                String tail = docId.substring(colon + 1);
                int slash = tail.lastIndexOf('/');
                return slash >= 0 ? tail.substring(slash + 1) : tail;
            }
        } catch (Throwable ignored) {}
        return "音乐目录";
    }

    private static final class MetaProbe {
        final String displayName;
        final String mimeType;
        final long sizeBytes;
        MetaProbe(String displayName, String mimeType, long sizeBytes) {
            this.displayName = displayName; this.mimeType = mimeType; this.sizeBytes = sizeBytes;
        }
    }

    private MetaProbe queryOpenableMeta(Uri uri) {
        String name = "音频文件.mp3";
        long size = 0L;
        ContentResolver cr = appContext.getContentResolver();
        String mime = cr.getType(uri);
        try (Cursor c = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.trim().isEmpty()) name = n.trim();
                if (!c.isNull(1)) size = Math.max(0L, c.getLong(1));
            }
        } catch (Throwable ignored) {}
        return new MetaProbe(name, mime != null ? mime : "", size);
    }

    private void ensureDiskSpace(long expectedBytes) {
        try {
            StatFs sf = new StatFs(musicDir.getAbsolutePath());
            long required = Math.max(MIN_FREE_BYTES, expectedBytes + 20L * 1024L * 1024L);
            if (sf.getAvailableBytes() < required) throw new IllegalStateException("存储空间不足，无法导入音频文件");
        } catch (IllegalStateException e) {
            throw e;
        } catch (Throwable ignored) {}
    }

    private void copyUriToFile(Uri uri, File target) throws Exception {
        try (InputStream in = appContext.getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IllegalStateException("无法打开所选音频文件");
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
            out.flush();
        }
    }

    private List<MusicFolderBinding> loadBindings() {
        List<MusicFolderBinding> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs().getString(KEY_BINDINGS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                MusicFolderBinding b = MusicFolderBinding.fromJson(arr.optJSONObject(i));
                if (b != null) out.add(b);
            }
        } catch (Throwable ignored) {}
        return out;
    }

    private void saveBindings(List<MusicFolderBinding> bindings) {
        JSONArray arr = new JSONArray();
        for (MusicFolderBinding b : bindings) arr.put(b.toJson());
        prefs().edit().putString(KEY_BINDINGS, arr.toString()).apply();
    }

    private List<MusicTrack> loadImportedTracks() {
        List<MusicTrack> out = new ArrayList<>();
        if (!indexFile.exists()) return out;
        try {
            JSONArray arr = new JSONArray(new String(MusicMetadataStore.readAllBytes(indexFile), StandardCharsets.UTF_8));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                MusicTrack t = MusicTrack.fromJson(o, metaStore.readCoverDataUrl(o != null ? o.optString("coverFileName", "") : ""));
                if (t == null) continue;
                String p = Uri.parse(t.uri).getPath();
                if (p != null && new File(p).exists()) out.add(t);
            }
        } catch (Throwable ignored) {}
        return out;
    }

    private void saveImportedTracks(List<MusicTrack> list) {
        JSONArray arr = new JSONArray();
        for (MusicTrack t : list) arr.put(t.toJson());
        MusicMetadataStore.writeAtomic(indexFile, arr.toString());
    }
}
