package com.studyworkbench.app.wallpaper;

import android.app.Activity;
import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;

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

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 壁纸桥接插件：
 * - 检测并跳转 Wallpaper Engine（io.wallpaperengine.weclient）或系统动态壁纸选择器；
 * - 管理 FLAG_SHOW_WALLPAPER 系统动态壁纸透传状态（仅开启/关闭切换时安全 recreate Activity）；
 * - 通过 SAF 绑定公共文件夹并扫描图片/动态视频/PC Steam 拷入目录，交由本地回环 Range 流服务播放。
 */
@CapacitorPlugin(name = "WallpaperBridge")
public class WallpaperBridgePlugin extends Plugin {
    private static final String WE_PACKAGE = "io.wallpaperengine.weclient";
    private static final String KEY_FOLDER_BINDINGS = "folder_bindings";

    private LocalMediaStreamServer streamServer;
    private final ExecutorService scanExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-wp-scan");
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
        ensureStreamServer();
    }

    private synchronized LocalMediaStreamServer ensureStreamServer() {
        if (streamServer == null) {
            streamServer = new LocalMediaStreamServer(getContext());
        }
        if (!streamServer.isRunning()) {
            try {
                streamServer.start();
            } catch (Exception ignored) {
                // 若极端端口受限则后续调用重试
            }
        }
        return streamServer;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(MainActivity.PREFS_WALLPAPER, Context.MODE_PRIVATE);
    }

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
            // Android 13 权限差异时优雅降级为未知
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
                // 尝试下一个兜底 Intent
            }
        }
        call.reject("当前系统未提供动态壁纸选择器，请到系统设置中手动切换");
    }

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
        Uri treeUri = (data != null) ? data.getData() : null;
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
        BindingRecord added = new BindingRecord(folderId, uriStr, displayName);
        bindings.add(0, added);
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
                // 授权已由系统收回时忽略
            }
        }
        scanExecutor.execute(() -> call.resolve(scanAllAndBuildPayload(bindings)));
    }

    private JSObject scanAllAndBuildPayload(List<BindingRecord> bindings) {
        LocalMediaStreamServer server = ensureStreamServer();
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
        server.replaceEntries(allEntries);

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
        if (server.isRunning()) {
            for (WallpaperFolderScanner.ScannedEntry entry : allEntries) {
                JSObject obj = new JSObject();
                obj.put("id", entry.id);
                obj.put("folderId", entry.folderId);
                obj.put("title", entry.title);
                obj.put("mediaKind", entry.mediaKind);
                obj.put("originTag", entry.originTag);
                obj.put("mediaUrl", server.buildMediaUrl(entry.id));
                obj.put("thumbUrl", server.buildThumbUrl(entry.id));
                obj.put("sizeBytes", entry.sizeBytes);
                itemsArr.put(obj);
            }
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
        } catch (Exception ignored) {
            // ignore corrupted prefs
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
        if (streamServer != null) {
            streamServer.shutdown();
            streamServer = null;
        }
        scanExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
