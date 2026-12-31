package com.studyworkbench.app.wallpaper;

import android.app.Activity;
import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.studyworkbench.app.MainActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 壁纸桥接插件：
 * - 系统动态壁纸透传与 Wallpaper Engine 联动；
 * - 公共文件夹 SAF 3 层扫描 + .mpkg 零复制解析 + 转码缓存自动命中；
 * - 原生私有壁纸仓库（绕开 IndexedDB 大 Blob）+ MediaExtractor 兼容性探测 + FFmpeg 自动转码与实时进度；
 * - 严格保持白名单 ID 校验与销毁释放。
 */
@CapacitorPlugin(name = "WallpaperBridge")
public class WallpaperBridgePlugin extends Plugin {
    private static final String WE_PACKAGE = "io.wallpaperengine.weclient";
    private static final String KEY_FOLDER_BINDINGS = "folder_bindings";
    private static final int MAX_THUMB_DIM = 360;
    private static final int COPY_BUF_SIZE = 64 * 1024;

    private LocalMediaStreamServer streamServer;
    private NativeWallpaperRepository repository;
    private VideoTranscoder transcoder;
    private final ConcurrentHashMap<String, WallpaperFolderScanner.ScannedEntry> lastFolderEntries = new ConcurrentHashMap<>();

    private final ExecutorService scanExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-wp-scan");
        t.setDaemon(true);
        return t;
    });
    private final ExecutorService importExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-wp-import");
        t.setDaemon(true);
        return t;
    });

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

    @Override
    public void load() {
        super.load();
        ensureCoreComponents();
        refreshNativeIndexSync();
    }

    private synchronized void ensureCoreComponents() {
        if (repository == null) {
            repository = new NativeWallpaperRepository(getContext());
        }
        if (transcoder == null) {
            transcoder = new VideoTranscoder(getContext());
        }
        if (streamServer == null) {
            streamServer = new LocalMediaStreamServer(getContext());
        }
        if (!streamServer.isRunning()) {
            try {
                streamServer.start();
            } catch (Exception ignored) {
                // 极端端口受限场景后续调用重试
            }
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(MainActivity.PREFS_WALLPAPER, Context.MODE_PRIVATE);
    }

    private void emitProgress(String id, String phase, int percent, String message) {
        JSObject data = new JSObject();
        data.put("id", id);
        data.put("phase", phase);
        data.put("percent", Math.max(0, Math.min(100, percent)));
        data.put("message", message);
        notifyListeners("transcodeProgress", data);
    }

    // ==================== 系统动态壁纸透传 ====================

    @PluginMethod
    public void getSystemWallpaperStatus(PluginCall call) {
        Context ctx = getContext();
        Activity act = getActivity();
        boolean passthroughActive = (act instanceof MainActivity)
            ? ((MainActivity) act).isAppliedPassthrough()
            : prefs().getBoolean(MainActivity.KEY_PASSTHROUGH, false);

        boolean weInstalled = isWallpaperEngineInstalled(ctx);
        boolean isLive = false;
        String activePkg = null;
        String activeLabel = null;
        try {
            WallpaperManager wm = WallpaperManager.getInstance(ctx);
            WallpaperInfo info = wm != null ? wm.getWallpaperInfo() : null;
            if (info != null) {
                isLive = true;
                activePkg = info.getPackageName();
                CharSequence label = info.loadLabel(ctx.getPackageManager());
                activeLabel = label != null ? label.toString() : activePkg;
            }
        } catch (Exception ignored) {
            // Android 13 权限差异时优雅降级
        }

        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("passthroughActive", passthroughActive);
        ret.put("weInstalled", weInstalled);
        ret.put("isLiveWallpaper", isLive);
        ret.put("activePackage", activePkg);
        ret.put("activeLabel", activeLabel);
        call.resolve(ret);
    }

    @PluginMethod
    public void setSystemWallpaperPassthrough(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", false));

        prefs().edit()
            .putBoolean(MainActivity.KEY_PASSTHROUGH, enabled)
            .putBoolean(MainActivity.KEY_LAST_DARK, isDark)
            .commit();

        Activity act = getActivity();
        if (!(act instanceof MainActivity)) {
            JSObject ret = new JSObject();
            ret.put("changed", false);
            ret.put("applied", enabled);
            call.resolve(ret);
            return;
        }
        MainActivity main = (MainActivity) act;
        boolean changed = main.isAppliedPassthrough() != enabled;

        JSObject ret = new JSObject();
        ret.put("changed", changed);
        ret.put("applied", enabled);
        call.resolve(ret);

        if (changed) {
            main.runOnUiThread(() -> main.getWindow().getDecorView().postDelayed(() -> {
                if (!main.isFinishing() && !main.isDestroyed()) {
                    main.recreate();
                }
            }, 90L));
        } else {
            main.runOnUiThread(() -> main.applyWallpaperWindowState(enabled, isDark));
        }
    }

    @PluginMethod
    public void openWallpaperEngine(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(WE_PACKAGE);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                JSObject ret = new JSObject();
                ret.put("opened", "wallpaper-engine");
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
            // 回退至系统选择器
        }
        openChooserInternal(call);
    }

    @PluginMethod
    public void openLiveWallpaperChooser(PluginCall call) {
        openChooserInternal(call);
    }

    private void openChooserInternal(PluginCall call) {
        Context ctx = getContext();
        Intent[] candidates = new Intent[] {
            new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER),
            new Intent(Intent.ACTION_SET_WALLPAPER),
        };
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                JSObject ret = new JSObject();
                ret.put("opened", "system-chooser");
                call.resolve(ret);
                return;
            } catch (Exception ignored) {
                // 尝试下一项
            }
        }
        call.reject("当前系统未提供动态壁纸选择器，请到系统设置中手动切换");
    }

    // ==================== 原生私有壁纸仓库 + FFmpeg 自动转码 ====================

    @PluginMethod
    public void listNativeWallpapers(PluginCall call) {
        ensureCoreComponents();
        importExecutor.execute(() -> {
            JSObject ret = buildNativeListPayload();
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void importNativeWallpaper(PluginCall call) {
        ensureCoreComponents();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
            "image/*",
            "video/*",
            "application/octet-stream",
            "application/x-mpkg",
        });
        try {
            startActivityForResult(call, intent, "onNativeWallpaperPicked");
        } catch (Exception e) {
            call.reject("无法打开系统文件选择器：" + e.getMessage());
        }
    }

    @ActivityCallback
    private void onNativeWallpaperPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = (result != null && result.getResultCode() == Activity.RESULT_OK)
            ? result.getData()
            : null;
        Uri uri = data != null ? data.getData() : null;
        if (uri == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        ensureCoreComponents();
        importExecutor.execute(() -> handleNativeImport(call, uri));
    }

    private void handleNativeImport(PluginCall call, Uri uri) {
        String id = repository.newNativeId();
        String[] meta = queryDisplayMeta(uri);
        String displayName = meta[0];
        String rawMime = meta[1];
        long sizeHint = -1L;
        try {
            if (!meta[2].isEmpty()) sizeHint = Long.parseLong(meta[2]);
        } catch (NumberFormatException ignored) {
            sizeHint = -1L;
        }

        try {
            if (WallpaperFolderScanner.isPackageFile(displayName)) {
                emitProgress(id, "probing", 4, "正在解析 .mpkg 壁纸包…");
                MpkgContainerParser.ParsedMpkg parsed =
                    MpkgContainerParser.parseMpkg(getContext(), "native", uri, displayName, sizeHint);
                if (parsed.entry == null) {
                    emitProgress(id, "error", 0, "纯 3D 场景包无法直接导入");
                    call.reject("该 .mpkg 是纯 3D 着色器场景包（无内嵌视频或图片），请使用「系统动态壁纸透传（Wallpaper Engine）」运行");
                    return;
                }
                WallpaperFolderScanner.ScannedEntry e = parsed.entry;
                if ("video".equals(e.mediaKind)) {
                    String videoFileName = guessExtFromMime(e.mimeType, ".mp4");
                    NativeWallpaperRepository.NativeWallpaperRecord rec = importVideoSource(
                        id, e.title, uri, e.sliceOffset, e.sliceLength, videoFileName, e.originTag, e.thumbUri, e.thumbSliceOffset, e.thumbSliceLength
                    );
                    if (rec == null) {
                        call.reject("CANCELLED");
                        return;
                    }
                    finalizeNativeImport(call, rec);
                } else {
                    String ext = guessExtFromMime(e.mimeType, ".png");
                    String fileName = id + ext;
                    File outFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), fileName);
                    copyUriSliceToFile(uri, e.sliceOffset, e.sliceLength, outFile);
                    String thumbName = saveImageThumbIfNeeded(id, outFile, e.mimeType);
                    NativeWallpaperRepository.NativeWallpaperRecord rec = new NativeWallpaperRepository.NativeWallpaperRecord(
                        id, e.title, "image", e.originTag, e.mimeType, fileName, thumbName,
                        outFile.length(), true, System.currentTimeMillis()
                    );
                    repository.saveRecord(rec);
                    finalizeNativeImport(call, rec);
                }
                return;
            }

            String kind = WallpaperFolderScanner.classifyMediaKind(displayName, rawMime);
            if (kind == null) {
                call.reject("不支持的文件格式：" + displayName);
                return;
            }
            String title = stripExtension(displayName);
            String mime = WallpaperFolderScanner.resolveMimeType(displayName, rawMime, kind);

            if ("video".equals(kind)) {
                NativeWallpaperRepository.NativeWallpaperRecord rec = importVideoSource(
                    id, title, uri, 0L, -1L, displayName, "local-video", null, 0L, -1L
                );
                if (rec == null) {
                    call.reject("CANCELLED");
                    return;
                }
                finalizeNativeImport(call, rec);
            } else {
                String ext = guessExtFromMime(mime, extensionOf(displayName, ".jpg"));
                String fileName = id + ext;
                File outFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), fileName);
                copyUriSliceToFile(uri, 0L, -1L, outFile);
                boolean isGif = WallpaperFolderScanner.isGifNameOrMime(displayName, mime);
                String originTag = isGif ? "local-gif" : "local-image";
                String thumbName = saveImageThumbIfNeeded(id, outFile, mime);
                NativeWallpaperRepository.NativeWallpaperRecord rec = new NativeWallpaperRepository.NativeWallpaperRecord(
                    id, title, "image", originTag, mime, fileName, thumbName,
                    outFile.length(), true, System.currentTimeMillis()
                );
                repository.saveRecord(rec);
                finalizeNativeImport(call, rec);
            }
        } catch (Exception e) {
            emitProgress(id, "error", 0, e.getMessage() != null ? e.getMessage() : "导入失败");
            call.reject(e.getMessage() != null ? e.getMessage() : "导入壁纸失败");
        }
    }

    /**
     * 探测视频兼容性：
     * - 合规则直接零转码落盘（optimized = true）；
     * - 不合规则自动调用 FFmpeg 转码为 WebView 100% 通杀 H.264 8-bit yuv420p MP4（optimized = true）。
     * 返回 null 表示用户取消。
     */
    private NativeWallpaperRepository.NativeWallpaperRecord importVideoSource(
        String id,
        String title,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String probeFileName,
        String originTag,
        Uri thumbUri,
        long thumbSliceOffset,
        long thumbSliceLength
    ) throws IOException {
        emitProgress(id, "probing", 4, "正在检测视频编码兼容性…");
        VideoCompatProbe.ProbeResult probe =
            VideoCompatProbe.probeUri(getContext(), uri, sliceOffset, sliceLength, probeFileName);

        String finalFileName = id + ".mp4";
        File finalFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), finalFileName);
        File tmpFile = repository.createTempFile(repository.getWallpapersDir(), id, ".tmp.mp4");

        if (probe.compatible) {
            emitProgress(id, "finalizing", 82, "编码已兼容，正在导入私有仓库…");
            try {
                copyUriSliceToFile(uri, sliceOffset, sliceLength, tmpFile);
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    throw new IOException("保存视频文件失败");
                }
            } catch (Exception e) {
                NativeWallpaperRepository.deleteQuietly(tmpFile);
                throw e;
            }
        } else {
            emitProgress(id, "transcoding", 10, "检测到 " + probe.reason + "，准备自动转码…");
            VideoTranscoder.TranscodeResult res = transcoder.transcodeUriToFile(
                uri, sliceOffset, sliceLength, probe.durationMs, tmpFile,
                (phase, pct, msg) -> emitProgress(id, phase, pct, msg)
            );
            if (res.cancelled) {
                NativeWallpaperRepository.deleteQuietly(tmpFile);
                emitProgress(id, "cancelled", 0, "已取消转码");
                return null;
            }
            if (!res.success) {
                NativeWallpaperRepository.deleteQuietly(tmpFile);
                throw new IOException(res.errorMessage);
            }
            if (finalFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                finalFile.delete();
            }
            if (!tmpFile.renameTo(finalFile)) {
                NativeWallpaperRepository.deleteQuietly(tmpFile);
                throw new IOException("转码后保存失败");
            }
        }

        String thumbName = saveVideoThumb(id, finalFile, thumbUri, thumbSliceOffset, thumbSliceLength);
        NativeWallpaperRepository.NativeWallpaperRecord rec = new NativeWallpaperRepository.NativeWallpaperRecord(
            id, title, "video", originTag, "video/mp4", finalFileName, thumbName,
            finalFile.length(), true, System.currentTimeMillis()
        );
        repository.saveRecord(rec);
        emitProgress(id, "done", 100, "导入完成");
        return rec;
    }

    private void finalizeNativeImport(PluginCall call, NativeWallpaperRepository.NativeWallpaperRecord rec) {
        JSObject payload = buildNativeListPayload();
        payload.put("cancelled", false);
        payload.put("item", recordToJs(rec));
        call.resolve(payload);
    }

    @PluginMethod
    public void deleteNativeWallpaper(PluginCall call) {
        ensureCoreComponents();
        String id = call.getString("id", "");
        importExecutor.execute(() -> {
            repository.deleteRecord(id);
            call.resolve(buildNativeListPayload());
        });
    }

    @PluginMethod
    public void transcodeFolderWallpaper(PluginCall call) {
        ensureCoreComponents();
        String id = call.getString("id", "");
        if (id == null || !id.matches("^[a-z0-9_]{12,32}$")) {
            call.reject("非法壁纸 ID");
            return;
        }
        WallpaperFolderScanner.ScannedEntry entry = lastFolderEntries.get(id);
        if (entry == null) {
            call.reject("未找到该文件夹壁纸，请先刷新目录");
            return;
        }
        if (!"video".equals(entry.mediaKind)) {
            call.reject("仅视频壁纸支持转码修复");
            return;
        }

        importExecutor.execute(() -> {
            File existing = repository.getTranscodedCacheFile(id);
            if (existing != null) {
                streamServer.overrideFolderWithCachedFile(id, existing);
                JSObject ret = new JSObject();
                ret.put("id", id);
                ret.put("mediaUrl", streamServer.buildMediaUrlWithVersion(id, existing.lastModified()));
                ret.put("optimized", true);
                ret.put("cached", true);
                ret.put("storageBytes", repository.computeStorageStats().bytes);
                call.resolve(ret);
                return;
            }

            try {
                emitProgress(id, "probing", 4, "正在分析视频解码失败原因…");
                VideoCompatProbe.ProbeResult probe = VideoCompatProbe.probeUri(
                    getContext(), entry.mediaUri, entry.sliceOffset, entry.sliceLength,
                    guessExtFromMime(entry.mimeType, ".mp4")
                );
                File tmpOut = repository.createTempFile(repository.getTranscodeCacheDir(), id, ".tmp.mp4");
                VideoTranscoder.TranscodeResult res = transcoder.transcodeUriToFile(
                    entry.mediaUri, entry.sliceOffset, entry.sliceLength, probe.durationMs, tmpOut,
                    (phase, pct, msg) -> emitProgress(id, phase, pct, msg)
                );
                if (res.cancelled) {
                    NativeWallpaperRepository.deleteQuietly(tmpOut);
                    emitProgress(id, "cancelled", 0, "已取消转码修复");
                    call.reject("CANCELLED");
                    return;
                }
                if (!res.success) {
                    NativeWallpaperRepository.deleteQuietly(tmpOut);
                    emitProgress(id, "error", 0, res.errorMessage);
                    call.reject(res.errorMessage);
                    return;
                }
                File committed = repository.commitTranscodedCacheFile(id, tmpOut);
                streamServer.overrideFolderWithCachedFile(id, committed);
                emitProgress(id, "done", 100, "已完成转码优化并缓存");

                JSObject ret = new JSObject();
                ret.put("id", id);
                ret.put("mediaUrl", streamServer.buildMediaUrlWithVersion(id, committed.lastModified()));
                ret.put("optimized", true);
                ret.put("cached", false);
                ret.put("storageBytes", repository.computeStorageStats().bytes);
                call.resolve(ret);
            } catch (Exception e) {
                emitProgress(id, "error", 0, e.getMessage() != null ? e.getMessage() : "转码修复失败");
                call.reject(e.getMessage() != null ? e.getMessage() : "转码修复失败");
            }
        });
    }

    @PluginMethod
    public void cancelTranscode(PluginCall call) {
        if (transcoder != null) {
            transcoder.cancelActive();
        }
        emitProgress("", "cancelled", 0, "已取消转码");
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getWallpaperStorageStats(PluginCall call) {
        ensureCoreComponents();
        importExecutor.execute(() -> {
            NativeWallpaperRepository.StorageSummary s = repository.computeStorageStats();
            JSObject ret = new JSObject();
            ret.put("bytes", s.bytes);
            ret.put("nativeCount", s.nativeCount);
            ret.put("cacheCount", s.cacheCount);
            call.resolve(ret);
        });
    }

    // ==================== 公共文件夹 SAF 扫描 ====================

    @PluginMethod
    public void pickWallpaperFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        try {
            startActivityForResult(call, intent, "onFolderPicked");
        } catch (Exception e) {
            call.reject("无法打开系统文件夹选择器：" + e.getMessage());
        }
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = (result != null && result.getResultCode() == Activity.RESULT_OK)
            ? result.getData()
            : null;
        Uri treeUri = data != null ? data.getData() : null;
        if (treeUri == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        try {
            int flags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if (flags == 0) flags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (SecurityException se) {
            call.reject("该目录受系统沙盒保护，请选择 Download 等公共文件夹");
            return;
        } catch (Exception e) {
            call.reject("授权目录失败：" + e.getMessage());
            return;
        }

        String uriStr = treeUri.toString();
        String folderId = WallpaperFolderScanner.stableHash(uriStr, 12);
        String displayName = WallpaperFolderScanner.resolveFolderDisplayName(getContext(), treeUri);

        List<BindingRecord> bindings = loadBindings();
        bindings.removeIf(b -> b.folderId.equals(folderId));
        bindings.add(0, new BindingRecord(folderId, uriStr, displayName));
        saveBindings(bindings);

        scanExecutor.execute(() -> {
            JSObject payload = scanAllAndBuildPayload(bindings);
            payload.put("cancelled", false);
            payload.put("addedFolderId", folderId);
            call.resolve(payload);
        });
    }

    @PluginMethod
    public void listFolderWallpapers(PluginCall call) {
        scanExecutor.execute(() -> {
            List<BindingRecord> bindings = loadBindings();
            call.resolve(scanAllAndBuildPayload(bindings));
        });
    }

    @PluginMethod
    public void refreshWallpaperFolders(PluginCall call) {
        scanExecutor.execute(() -> {
            List<BindingRecord> bindings = loadBindings();
            call.resolve(scanAllAndBuildPayload(bindings));
        });
    }

    @PluginMethod
    public void removeWallpaperFolder(PluginCall call) {
        String folderId = call.getString("folderId", "");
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
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(removed.treeUri),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (Exception ignored) {
                // ignore
            }
        }
        scanExecutor.execute(() -> call.resolve(scanAllAndBuildPayload(bindings)));
    }

    // ==================== 内部工具方法 ====================

    private void refreshNativeIndexSync() {
        List<NativeWallpaperRepository.NativeWallpaperRecord> records = repository.listRecords();
        streamServer.replaceNativeEntries(records, repository);
    }

    private JSObject buildNativeListPayload() {
        List<NativeWallpaperRepository.NativeWallpaperRecord> records = repository.listRecords();
        streamServer.replaceNativeEntries(records, repository);
        JSArray arr = new JSArray();
        if (streamServer.isRunning()) {
            for (NativeWallpaperRepository.NativeWallpaperRecord r : records) {
                arr.put(recordToJs(r));
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", arr);
        ret.put("storageBytes", repository.computeStorageStats().bytes);
        return ret;
    }

    private JSObject recordToJs(NativeWallpaperRepository.NativeWallpaperRecord r) {
        JSObject obj = new JSObject();
        obj.put("id", r.id);
        obj.put("title", r.title);
        obj.put("mediaKind", r.mediaKind);
        obj.put("originTag", r.originTag);
        obj.put("mimeType", r.mimeType);
        obj.put("mediaUrl", streamServer.buildMediaUrl(r.id));
        obj.put("thumbUrl", repository.getThumbFile(r) != null ? streamServer.buildThumbUrl(r.id) : null);
        obj.put("sizeBytes", r.sizeBytes);
        obj.put("optimized", r.optimized);
        obj.put("createdAt", r.createdAt);
        return obj;
    }

    private JSObject scanAllAndBuildPayload(List<BindingRecord> bindings) {
        ensureCoreComponents();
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
                    WallpaperFolderScanner.scanFolder(getContext(), b.folderId, treeUri, remaining);
                b.itemCount = res.entries.size();
                b.skippedSceneCount = res.skippedSceneCount;
                b.lastScannedAt = now;
                allEntries.addAll(res.entries);
                validBindings.add(b);
            } catch (SecurityException se) {
                bindingsChanged = true;
            } catch (Exception ignored) {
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
        if (streamServer.isRunning()) {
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
                obj.put("thumbUrl", streamServer.buildThumbUrl(entry.id));
                obj.put("sizeBytes", optimized ? cached.length() : entry.sizeBytes);
                obj.put("optimized", optimized);
                itemsArr.put(obj);
            }
        }

        JSObject ret = new JSObject();
        ret.put("bindings", bindingsArr);
        ret.put("items", itemsArr);
        return ret;
    }

    private String[] queryDisplayMeta(Uri uri) {
        String name = "自定义壁纸";
        String mime = "";
        String size = "";
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String t = resolver.getType(uri);
            if (t != null) mime = t;
        } catch (Exception ignored) {
            // ignore
        }
        String[] cols = new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        try (Cursor c = resolver.query(uri, cols, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idxName = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int idxSize = c.getColumnIndex(OpenableColumns.SIZE);
                if (idxName >= 0 && !c.isNull(idxName)) {
                    String n = c.getString(idxName);
                    if (n != null && !n.trim().isEmpty()) name = n.trim();
                }
                if (idxSize >= 0 && !c.isNull(idxSize)) {
                    size = String.valueOf(c.getLong(idxSize));
                }
            }
        } catch (Exception ignored) {
            // ignore
        }
        return new String[] { name, mime, size };
    }

    private void copyUriSliceToFile(Uri uri, long sliceOffset, long sliceLength, File outFile) throws IOException {
        try (AssetFileDescriptor afd = getContext().getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) throw new IOException("无法打开源文件");
            long base = Math.max(0L, afd.getStartOffset());
            long relOff = Math.max(0L, sliceOffset);
            try (FileInputStream fis = afd.createInputStream();
                 FileOutputStream fos = new FileOutputStream(outFile)) {
                if (relOff > 0) {
                    boolean seeked = false;
                    try {
                        FileChannel ch = fis.getChannel();
                        ch.position(base + relOff);
                        seeked = true;
                    } catch (IOException ignored) {
                        seeked = false;
                    }
                    // afd.createInputStream() 初始位置已在 base，不可寻址时仅跳过相对偏移 relOff
                    if (!seeked) skipFully(fis, relOff);
                }
                byte[] buf = new byte[COPY_BUF_SIZE];
                long copied = 0L;
                while (true) {
                    int maxRead = buf.length;
                    if (sliceLength > 0) {
                        long rem = sliceLength - copied;
                        if (rem <= 0) break;
                        maxRead = (int) Math.min(buf.length, rem);
                    }
                    int n = fis.read(buf, 0, maxRead);
                    if (n < 0) break;
                    fos.write(buf, 0, n);
                    copied += n;
                }
                fos.flush();
            }
        }
    }

    private String saveImageThumbIfNeeded(String id, File imgFile, String mime) {
        if ("image/gif".equalsIgnoreCase(mime)) return "";
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(imgFile.getAbsolutePath(), bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return "";
            int sample = 1;
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            while (longest / sample > MAX_THUMB_DIM * 2) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeFile(imgFile.getAbsolutePath(), opts);
            return writeScaledThumb(id, bmp);
        } catch (Exception e) {
            return "";
        }
    }

    private String saveVideoThumb(String id, File videoFile, Uri previewUri, long previewOff, long previewLen) {
        if (previewUri != null && previewLen > 0) {
            try (AssetFileDescriptor afd = getContext().getContentResolver().openAssetFileDescriptor(previewUri, "r")) {
                if (afd != null) {
                    long base = Math.max(0L, afd.getStartOffset()) + Math.max(0L, previewOff);
                    try (FileInputStream fis = afd.createInputStream()) {
                        fis.getChannel().position(base);
                        Bitmap bmp = BitmapFactory.decodeStream(MpkgContainerParser.openBoundedStream(fis, previewLen));
                        String name = writeScaledThumb(id, bmp);
                        if (!name.isEmpty()) return name;
                    }
                }
            } catch (Exception ignored) {
                // 回退至视频首帧抽取
            }
        }
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(videoFile.getAbsolutePath());
            Bitmap frame = retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (frame == null) frame = retriever.getFrameAtTime(-1);
            return writeScaledThumb(id, frame);
        } catch (Exception e) {
            return "";
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {
                // ignore
            }
        }
    }

    private String writeScaledThumb(String id, Bitmap src) {
        if (src == null) return "";
        Bitmap scaled = src;
        try {
            int w = src.getWidth();
            int h = src.getHeight();
            int longest = Math.max(w, h);
            if (longest > MAX_THUMB_DIM) {
                float ratio = (float) MAX_THUMB_DIM / (float) longest;
                scaled = Bitmap.createScaledBitmap(src, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
            }
            String thumbName = id + "_thumb.jpg";
            File out = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), thumbName);
            File tmp = repository.createTempFile(repository.getWallpapersDir(), id + "_t", ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 82, fos);
            }
            if (out.exists()) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
            }
            if (tmp.renameTo(out)) return thumbName;
            NativeWallpaperRepository.deleteQuietly(tmp);
            return "";
        } catch (Exception e) {
            return "";
        } finally {
            if (scaled != src && !scaled.isRecycled()) scaled.recycle();
            if (!src.isRecycled()) src.recycle();
        }
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long rem = bytes;
        byte[] discard = new byte[16384];
        while (rem > 0) {
            long s = in.skip(rem);
            if (s > 0) rem -= s;
            else {
                int r = in.read(discard, 0, (int) Math.min(discard.length, rem));
                if (r < 0) break;
                rem -= r;
            }
        }
    }

    private static String guessExtFromMime(String mime, String fallback) {
        if (mime == null) return fallback;
        String m = mime.toLowerCase(Locale.US);
        if (m.contains("mp4")) return ".mp4";
        if (m.contains("webm")) return ".webm";
        if (m.contains("quicktime")) return ".mov";
        if (m.contains("matroska")) return ".mkv";
        if (m.contains("gif")) return ".gif";
        if (m.contains("webp")) return ".webp";
        if (m.contains("png")) return ".png";
        if (m.contains("avif")) return ".avif";
        if (m.contains("heic")) return ".heic";
        if (m.contains("bmp")) return ".bmp";
        if (m.contains("jpeg") || m.contains("jpg")) return ".jpg";
        return fallback;
    }

    private static String extensionOf(String name, String fallback) {
        if (name == null) return fallback;
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(dot).toLowerCase(Locale.US) : fallback;
    }

    private static String stripExtension(String name) {
        if (name == null || name.isEmpty()) return "自定义壁纸";
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        return base.trim().isEmpty() ? "自定义壁纸" : base.trim();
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
        } catch (Exception ignored) {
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
            } catch (Exception ignored) {
                // ignore
            }
        }
        prefs().edit().putString(KEY_FOLDER_BINDINGS, arr.toString()).apply();
    }

    private boolean isWallpaperEngineInstalled(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        if (pm.getLaunchIntentForPackage(WE_PACKAGE) != null) return true;
        try {
            pm.getPackageInfo(WE_PACKAGE, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (transcoder != null) {
            transcoder.cancelActive();
        }
        if (streamServer != null) {
            streamServer.shutdown();
            streamServer = null;
        }
        scanExecutor.shutdownNow();
        importExecutor.shutdownNow();
        lastFolderEntries.clear();
        super.handleOnDestroy();
    }
}
