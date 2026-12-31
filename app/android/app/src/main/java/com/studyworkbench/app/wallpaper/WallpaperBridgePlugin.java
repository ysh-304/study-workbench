package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.studyworkbench.app.CrashDiagnostics;
import com.studyworkbench.app.MainActivity;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 壁纸桥接插件薄路由层（主进程绝不直接加载 FFmpeg）：
 * 仅保留 Capacitor @PluginMethod 参数解析、ActivityResult 转发、进度事件推送与线程池生命周期管理。
 */
@CapacitorPlugin(name = "WallpaperBridge")
public class WallpaperBridgePlugin extends Plugin {
    @FunctionalInterface
    private interface CallTask { JSObject run() throws Exception; }

    private LocalMediaStreamServer streamServer;
    private NativeWallpaperRepository repository;
    private TranscodeCircuitBreaker circuitBreaker;
    private WallpaperTranscodeClient transcodeClient;
    private FolderBindingManager folderBindings;
    private WallpaperImportCoordinator importCoordinator;
    private WallpaperTranscodeCoordinator transcodeCoordinator;

    private final AtomicBoolean extractCancelled = new AtomicBoolean(false);
    private final ExecutorService scanExecutor = newDaemonExecutor("swb-wp-scan");
    private final ExecutorService importExecutor = newDaemonExecutor("swb-wp-import");
    private final ExecutorService probeExecutor = newDaemonExecutor("swb-wp-probe");

    private static ExecutorService newDaemonExecutor(String name) {
        return Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, name); t.setDaemon(true); return t; });
    }

    @Override
    public void load() {
        super.load();
        ensureCoreComponents();
        circuitBreaker.recoverOnStartup(getContext(), repository);
        importCoordinator.refreshNativeIndexSync();
    }

    private synchronized void ensureCoreComponents() {
        if (repository == null) repository = new NativeWallpaperRepository(getContext());
        if (circuitBreaker == null) circuitBreaker = new TranscodeCircuitBreaker(getContext());
        if (transcodeClient == null) transcodeClient = new WallpaperTranscodeClient(getContext());
        if (streamServer == null) streamServer = LocalMediaStreamServer.getInstance(getContext());
        if (folderBindings == null) folderBindings = new FolderBindingManager(getContext(), repository, streamServer);
        if (importCoordinator == null) importCoordinator = new WallpaperImportCoordinator(getContext(), repository, streamServer, circuitBreaker, transcodeClient);
        if (transcodeCoordinator == null) transcodeCoordinator = new WallpaperTranscodeCoordinator(getContext(), repository, streamServer, circuitBreaker, transcodeClient, folderBindings, importCoordinator);
        streamServer.claimOwner(this);
    }

    private SharedPreferences prefs() { return getContext().getSharedPreferences(MainActivity.PREFS_WALLPAPER, Context.MODE_PRIVATE); }

    private void emitProgress(String id, String phase, int percent, String message) {
        JSObject data = new JSObject();
        data.put("id", id); data.put("phase", phase); data.put("percent", Math.max(0, Math.min(100, percent))); data.put("message", message);
        notifyListeners("transcodeProgress", data);
    }

    private void runAsync(ExecutorService exec, PluginCall call, String progressId, String fallbackErr, CallTask task) {
        ensureCoreComponents();
        exec.execute(() -> {
            try {
                JSObject ret = task.run();
                if (ret == null) call.reject("CANCELLED");
                else call.resolve(ret);
            } catch (Throwable t) {
                String msg = MediaIoUtils.safeThrowableMsg(t, fallbackErr);
                if (progressId != null) emitProgress(progressId, "error", 0, msg);
                call.reject(msg);
            }
        });
    }

    @PluginMethod public void getSystemWallpaperStatus(PluginCall call) {
        call.resolve(SystemWallpaperController.getStatus(getContext(), getActivity(), prefs()));
    }

    @PluginMethod public void setSystemWallpaperPassthrough(PluginCall call) {
        call.resolve(SystemWallpaperController.setPassthrough(getActivity(), prefs(),
            Boolean.TRUE.equals(call.getBoolean("enabled", false)), Boolean.TRUE.equals(call.getBoolean("isDark", false))));
    }

    @PluginMethod public void openWallpaperEngine(PluginCall call) {
        JSObject ret = SystemWallpaperController.openWallpaperEngine(getContext());
        if (ret != null) call.resolve(ret); else call.reject("当前系统未提供动态壁纸选择器，请到系统设置中手动切换");
    }

    @PluginMethod public void openLiveWallpaperChooser(PluginCall call) {
        JSObject ret = SystemWallpaperController.openLiveWallpaperChooser(getContext());
        if (ret != null) call.resolve(ret); else call.reject("当前系统未提供动态壁纸选择器，请到系统设置中手动切换");
    }

    @PluginMethod public void consumeTranscodeRecovery(PluginCall call) {
        ensureCoreComponents();
        JSObject ret = new JSObject();
        try {
            TranscodeCircuitBreaker.RecoveryInfo info = circuitBreaker.consumePendingRecovery();
            JSArray failedArr = new JSArray();
            for (TranscodeCircuitBreaker.FailedRecord r : circuitBreaker.listFailedRecords()) {
                JSObject o = new JSObject();
                o.put("id", r.id); o.put("title", r.title); o.put("reason", r.reason); o.put("failedAt", r.failedAt);
                failedArr.put(o);
            }
            ret.put("recovered", info.recovered); ret.put("crashedId", info.crashedId);
            ret.put("title", info.title); ret.put("reason", info.reason); ret.put("crashedAt", info.crashedAt);
            ret.put("failedRecords", failedArr);
        } catch (Throwable t) {
            ret.put("recovered", false); ret.put("crashedId", ""); ret.put("title", ""); ret.put("reason", "");
            ret.put("crashedAt", 0); ret.put("failedRecords", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod public void getCrashDiagnostics(PluginCall call) {
        runAsync(importExecutor, call, null, "读取诊断日志失败", () -> {
            CrashDiagnostics.DiagnosticsReport r = CrashDiagnostics.collectFullDiagnostics(getContext(), circuitBreaker);
            JSObject ret = new JSObject();
            ret.put("hasRecords", r.hasRecords); ret.put("summary", r.summary); ret.put("reportText", r.reportText); ret.put("generatedAt", r.generatedAt);
            return ret;
        });
    }

    @PluginMethod public void getMediaStreamConfig(PluginCall call) {
        ensureCoreComponents();
        JSObject ret = new JSObject();
        ret.put("selftestUrl", streamServer.buildSelftestUrl());
        ret.put("rangePreSeekMode", streamServer.isRangePreSeekMode());
        ret.put("selftestCompleted", streamServer.isSelftestCompleted());
        ret.put("selftestSummary", streamServer.getSelftestSummary());
        call.resolve(ret);
    }

    @PluginMethod public void setRangePreSeekMode(PluginCall call) {
        ensureCoreComponents();
        Integer statusObj = call.getInt("httpStatus", 0);
        Object elapsedObj = call.getData().opt("elapsedMs");
        long elapsedMs = (elapsedObj instanceof Number) ? ((Number) elapsedObj).longValue() : 0L;
        streamServer.recordSelftestOutcome(Boolean.TRUE.equals(call.getBoolean("preSeek", false)),
            call.getString("verdict", ""), call.getString("rawText", ""), statusObj != null ? statusObj : 0, elapsedMs);
        JSObject ret = new JSObject();
        ret.put("rangePreSeekMode", streamServer.isRangePreSeekMode());
        ret.put("selftestSummary", streamServer.getSelftestSummary());
        call.resolve(ret);
    }

    @PluginMethod public void probeWallpaperCompat(PluginCall call) { handleProbeWallpaperCompat(call); }
    @PluginMethod public void probeFolderWallpaper(PluginCall call) { handleProbeWallpaperCompat(call); }

    private void handleProbeWallpaperCompat(PluginCall call) {
        ensureCoreComponents();
        String id = call.getString("id", "");
        if (!MediaIoUtils.isValidWallpaperId(id)) {
            call.resolve(WallpaperTranscodeCoordinator.buildProbeJson(id != null ? id : "", false, false, true, "非法壁纸 ID，已跳过快检", 0, 0, 0f, 0L, "", 0L));
            return;
        }
        probeExecutor.execute(() -> call.resolve(transcodeCoordinator.probeWallpaperCompat(id)));
    }

    @PluginMethod public void listNativeWallpapers(PluginCall call) {
        runAsync(importExecutor, call, null, "读取原生壁纸列表失败", () -> importCoordinator.buildNativeListPayload());
    }

    @PluginMethod public void importNativeWallpaper(PluginCall call) {
        ensureCoreComponents();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*", "application/octet-stream", "application/x-mpkg" });
        try { startActivityForResult(call, intent, "onNativeWallpaperPicked"); }
        catch (Throwable e) { call.reject("无法打开系统文件选择器：" + e.getMessage()); }
    }

    @ActivityCallback private void onNativeWallpaperPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = (result != null && result.getResultCode() == android.app.Activity.RESULT_OK && result.getData() != null)
            ? result.getData().getData() : null;
        if (uri == null) { JSObject ret = new JSObject(); ret.put("cancelled", true); call.resolve(ret); return; }
        runAsync(importExecutor, call, "", "导入壁纸失败",
            () -> importCoordinator.importFromUri(uri, extractCancelled, (phase, pct, msg) -> emitProgress("", phase, pct, msg)));
    }

    @PluginMethod public void deleteNativeWallpaper(PluginCall call) {
        String id = call.getString("id", "");
        runAsync(importExecutor, call, null, "删除原生壁纸失败", () -> importCoordinator.deleteNative(id));
    }

    @PluginMethod public void transcodeFolderWallpaper(PluginCall call) {
        ensureCoreComponents();
        String id = call.getString("id", "");
        if (!MediaIoUtils.isValidWallpaperId(id)) { call.reject("非法壁纸 ID"); return; }
        WallpaperFolderScanner.ScannedEntry entry = folderBindings.getEntry(id);
        if (entry == null) { call.reject("未找到该文件夹壁纸，请先刷新目录"); return; }
        if (!"video".equals(entry.mediaKind)) { call.reject("仅视频壁纸支持转码修复"); return; }
        boolean force = Boolean.TRUE.equals(call.getBoolean("force", false));
        String fmt = call.getString("targetFormat", "mp4");
        runAsync(importExecutor, call, id, "转码修复失败",
            () -> transcodeCoordinator.transcodeFolderWallpaper(id, entry, force, fmt, extractCancelled, (p, pct, m) -> emitProgress(id, p, pct, m)));
    }

    @PluginMethod public void retranscodeNativeWallpaper(PluginCall call) {
        ensureCoreComponents();
        String id = call.getString("id", "");
        if (id == null || !id.startsWith("nw_")) { call.reject("非法原生壁纸 ID"); return; }
        NativeWallpaperRepository.NativeWallpaperRecord orig = repository.findRecord(id);
        if (orig == null || !"video".equals(orig.mediaKind)) { call.reject("未找到该原生视频壁纸"); return; }
        File origFile = repository.getMediaFile(orig);
        if (origFile == null || !origFile.exists() || origFile.length() < 256L) { call.reject("原视频文件已缺失"); return; }
        boolean force = !Boolean.FALSE.equals(call.getBoolean("force", true));
        String fmt = call.getString("targetFormat", "mp4");
        runAsync(importExecutor, call, id, "强制重转失败",
            () -> transcodeCoordinator.retranscodeNativeWallpaper(id, orig, origFile, force, fmt, extractCancelled, (p, pct, m) -> emitProgress(id, p, pct, m)));
    }

    @PluginMethod public void cancelTranscode(PluginCall call) {
        extractCancelled.set(true);
        if (transcodeClient != null) transcodeClient.cancelActive();
        emitProgress("", "cancelled", 0, "已取消转码");
        JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
    }

    @PluginMethod public void getWallpaperStorageStats(PluginCall call) {
        runAsync(importExecutor, call, null, "统计壁纸存储占用失败", () -> {
            NativeWallpaperRepository.StorageSummary s = repository.computeStorageStats();
            JSObject ret = new JSObject();
            ret.put("bytes", s.bytes); ret.put("nativeCount", s.nativeCount); ret.put("cacheCount", s.cacheCount);
            return ret;
        });
    }

    @PluginMethod public void pickWallpaperFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try { startActivityForResult(call, intent, "onFolderPicked"); }
        catch (Throwable e) { call.reject("无法打开系统文件夹选择器：" + e.getMessage()); }
    }

    @ActivityCallback private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = (result != null && result.getResultCode() == android.app.Activity.RESULT_OK) ? result.getData() : null;
        Uri treeUri = data != null ? data.getData() : null;
        if (treeUri == null) { JSObject ret = new JSObject(); ret.put("cancelled", true); call.resolve(ret); return; }
        try {
            int flags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags == 0 ? Intent.FLAG_GRANT_READ_URI_PERMISSION : flags);
        } catch (SecurityException se) { call.reject("该目录受系统沙盒保护，请选择 Download 等公共文件夹"); return; }
        catch (Throwable e) { call.reject("授权目录失败：" + e.getMessage()); return; }
        runAsync(scanExecutor, call, null, "扫描文件夹失败", () -> folderBindings.addFolderAndScan(treeUri));
    }

    @PluginMethod public void listFolderWallpapers(PluginCall call) {
        runAsync(scanExecutor, call, null, "读取文件夹壁纸失败", () -> folderBindings.scanAllAndBuildPayload());
    }

    @PluginMethod public void refreshWallpaperFolders(PluginCall call) {
        runAsync(scanExecutor, call, null, "刷新壁纸目录失败", () -> folderBindings.scanAllAndBuildPayload());
    }

    @PluginMethod public void removeWallpaperFolder(PluginCall call) {
        String folderId = call.getString("folderId", "");
        runAsync(scanExecutor, call, null, "移除目录后刷新失败", () -> folderBindings.removeFolderAndScan(folderId));
    }

    @Override
    protected void handleOnDestroy() {
        extractCancelled.set(true);
        if (transcodeClient != null) { transcodeClient.shutdown(); transcodeClient = null; }
        if (streamServer != null) { streamServer.clearIfOwner(this); streamServer = null; }
        if (folderBindings != null) { folderBindings.clear(); folderBindings = null; }
        scanExecutor.shutdownNow();
        importExecutor.shutdownNow();
        probeExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
