package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.studyworkbench.app.MainActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SAF 公共壁纸目录绑定持久化、全量扫描与索引管理器。
 */
final class FolderBindingManager {
    private static final String KEY_FOLDER_BINDINGS = "folder_bindings";

    private static final class BindingRecord {
        final String folderId;
        final String treeUri;
        final String displayName;
        int itemCount;
        int skippedSceneCount;
        long lastScannedAt;

        BindingRecord(String folderId, String treeUri, String displayName) {
            this.folderId = folderId;
            this.treeUri = treeUri;
            this.displayName = displayName;
        }
    }

    private final Context appContext;
    private final NativeWallpaperRepository repository;
    private final LocalMediaStreamServer streamServer;
    private final ConcurrentHashMap<String, WallpaperFolderScanner.ScannedEntry> lastFolderEntries = new ConcurrentHashMap<>();

    FolderBindingManager(
        Context context,
        NativeWallpaperRepository repository,
        LocalMediaStreamServer streamServer
    ) {
        this.appContext = context.getApplicationContext();
        this.repository = repository;
        this.streamServer = streamServer;
    }

    private SharedPreferences prefs() {
        return appContext.getSharedPreferences(MainActivity.PREFS_WALLPAPER, Context.MODE_PRIVATE);
    }

    WallpaperFolderScanner.ScannedEntry getEntry(String id) {
        return id != null ? lastFolderEntries.get(id) : null;
    }

    void clear() {
        lastFolderEntries.clear();
    }

    JSObject addFolderAndScan(Uri treeUri) {
        String uriStr = treeUri.toString();
        String folderId = MediaIoUtils.stableHash(uriStr, 12);
        String displayName = WallpaperFolderScanner.resolveFolderDisplayName(appContext, treeUri);

        List<BindingRecord> bindings = loadBindings();
        bindings.removeIf(b -> b.folderId.equals(folderId));
        bindings.add(0, new BindingRecord(folderId, uriStr, displayName));
        saveBindings(bindings);

        JSObject payload = scanAndBuildPayload(bindings);
        payload.put("cancelled", false);
        payload.put("addedFolderId", folderId);
        return payload;
    }

    JSObject scanAllAndBuildPayload() {
        return scanAndBuildPayload(loadBindings());
    }

    JSObject removeFolderAndScan(String folderId) {
        List<BindingRecord> bindings = loadBindings();
        BindingRecord removed = null;
        for (BindingRecord b : bindings) {
            if (b.folderId.equals(folderId)) {
                removed = b;
                break;
            }
        }
        if (removed != null) {
            bindings.remove(removed);
            saveBindings(bindings);
            try {
                appContext.getContentResolver().releasePersistableUriPermission(
                    Uri.parse(removed.treeUri),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (Throwable ignored) {
                // ignore
            }
        }
        return scanAndBuildPayload(bindings);
    }

    private JSObject scanAndBuildPayload(List<BindingRecord> bindings) {
        List<WallpaperFolderScanner.ScannedEntry> allEntries = new ArrayList<>();
        List<BindingRecord> validBindings = new ArrayList<>();
        boolean bindingsChanged = false;
        long now = System.currentTimeMillis();

        for (BindingRecord b : bindings) {
            try {
                Uri treeUri = Uri.parse(b.treeUri);
                int remaining = WallpaperFolderScanner.MAX_ITEMS - allEntries.size();
                if (remaining <= 0) {
                    validBindings.add(b);
                    continue;
                }
                WallpaperFolderScanner.FolderScanResult res =
                    WallpaperFolderScanner.scanFolder(appContext, b.folderId, treeUri, remaining);
                b.itemCount = res.entries.size();
                b.skippedSceneCount = res.skippedSceneCount;
                b.lastScannedAt = now;
                allEntries.addAll(res.entries);
                validBindings.add(b);
            } catch (SecurityException se) {
                bindingsChanged = true;
            } catch (Throwable ignored) {
                validBindings.add(b);
            }
        }

        if (bindingsChanged) {
            saveBindings(validBindings);
        }
        lastFolderEntries.clear();
        for (WallpaperFolderScanner.ScannedEntry e : allEntries) {
            lastFolderEntries.put(e.id, e);
        }
        streamServer.replaceFolderEntries(allEntries, repository);

        JSArray bindingsArr = new JSArray();
        for (BindingRecord b : validBindings) {
            JSObject obj = new JSObject();
            obj.put("folderId", b.folderId);
            obj.put("displayName", b.displayName);
            obj.put("itemCount", b.itemCount);
            obj.put("skippedSceneCount", b.skippedSceneCount);
            obj.put("lastScannedAt", b.lastScannedAt);
            bindingsArr.put(obj);
        }

        JSArray itemsArr = new JSArray();
        for (WallpaperFolderScanner.ScannedEntry entry : allEntries) {
            File cached = "video".equals(entry.mediaKind)
                ? repository.getTranscodedCacheFile(entry.id)
                : null;
            boolean optimized = cached != null;
            JSObject obj = new JSObject();
            obj.put("id", entry.id);
            obj.put("folderId", entry.folderId);
            obj.put("title", entry.title);
            obj.put("mediaKind", entry.mediaKind);
            obj.put("originTag", entry.originTag);
            obj.put("mediaUrl", optimized
                ? streamServer.buildMediaUrlWithVersion(entry.id, cached.lastModified())
                : streamServer.buildMediaUrl(entry.id));
            obj.put("thumbUrl", optimized
                ? streamServer.buildThumbUrlWithVersion(entry.id, cached.lastModified())
                : streamServer.buildThumbUrl(entry.id));
            obj.put("sizeBytes", optimized ? cached.length() : entry.sizeBytes);
            obj.put("optimized", optimized);
            itemsArr.put(obj);
        }

        JSObject ret = new JSObject();
        ret.put("bindings", bindingsArr);
        ret.put("items", itemsArr);
        return ret;
    }

    private List<BindingRecord> loadBindings() {
        List<BindingRecord> list = new ArrayList<>();
        String raw = prefs().getString(KEY_FOLDER_BINDINGS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("folderId", "");
                String uri = o.optString("treeUri", "");
                String name = o.optString("displayName", "公共壁纸目录");
                if (!id.isEmpty() && !uri.isEmpty()) {
                    list.add(new BindingRecord(id, uri, name));
                }
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return list;
    }

    private void saveBindings(List<BindingRecord> bindings) {
        JSONArray arr = new JSONArray();
        for (BindingRecord b : bindings) {
            try {
                JSONObject o = new JSONObject();
                o.put("folderId", b.folderId);
                o.put("treeUri", b.treeUri);
                o.put("displayName", b.displayName);
                arr.put(o);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        prefs().edit().putString(KEY_FOLDER_BINDINGS, arr.toString()).apply();
    }
}
