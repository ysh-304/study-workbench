package com.studyworkbench.app.music;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 双源音乐播放器 Capacitor 薄路由层：
 * 收口本机离线曲库、前台媒体服务与外部音乐会话控制。
 */
@CapacitorPlugin(name = "MusicPlayer")
public class MusicPlayerPlugin extends Plugin {
    @FunctionalInterface
    private interface CallTask { JSObject run() throws Exception; }

    private MusicLibraryManager libraryManager;
    private ExternalMediaSessionBridge externalBridge;
    private ExternalMusicWakeController wakeController;
    private OnlineLyricsFetcher onlineLyricsFetcher;
    private volatile String pendingLyricTrackId = "";
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-music-io");
        t.setDaemon(true);
        return t;
    });
    private final ExecutorService lyricsExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "swb-music-lyrics");
        t.setDaemon(true);
        return t;
    });

    @Override
    public void load() {
        super.load();
        ensureComponents();
    }

    private synchronized void ensureComponents() {
        if (libraryManager == null) libraryManager = new MusicLibraryManager(getContext());
        if (onlineLyricsFetcher == null) onlineLyricsFetcher = new OnlineLyricsFetcher(getContext());
        if (externalBridge == null) {
            externalBridge = new ExternalMediaSessionBridge(getContext(), status -> notifyListeners("externalStateChanged", status));
            externalBridge.startListening();
        }
        if (wakeController == null) {
            wakeController = new ExternalMusicWakeController(getContext(), externalBridge);
        }
        ExternalLyricCapture.setListener(snap -> notifyListeners("externalLyricChanged", snap));
        MusicPlaybackService.setListener(state -> notifyListeners("localStateChanged", state));
    }

    private void runAsync(PluginCall call, String fallbackErr, CallTask task) {
        ensureComponents();
        ioExecutor.execute(() -> {
            try {
                JSObject ret = task.run();
                if (ret == null) call.reject("CANCELLED");
                else call.resolve(ret);
            } catch (Throwable t) {
                String msg = t.getMessage();
                call.reject(msg != null && !msg.trim().isEmpty() ? msg.trim() : fallbackErr);
            }
        });
    }

    private void sendServiceAction(String action, String trackId, long posMs) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, MusicPlaybackService.class);
        intent.setAction(action);
        if (trackId != null) intent.putExtra("trackId", trackId);
        if (posMs >= 0L) intent.putExtra("positionMs", posMs);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && MusicPlaybackService.ACTION_PLAY_TRACK.equals(action)) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void listLibrary(PluginCall call) {
        runAsync(call, "读取曲库失败", () -> {
            JSObject res = libraryManager.listLibrary();
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void pickMusicFolder(PluginCall call) {
        ensureComponents();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "handlePickFolderResult");
        } catch (Throwable t) {
            call.reject("当前系统不支持目录选择");
        }
    }

    @ActivityCallback
    private void handlePickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri treeUri = result.getData().getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Throwable ignored) {}
        runAsync(call, "扫描音乐目录失败", () -> {
            JSObject res = libraryManager.addFolderAndScan(treeUri);
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void refreshMusicFolders(PluginCall call) {
        runAsync(call, "刷新音乐目录失败", () -> {
            JSObject res = libraryManager.refreshFolders();
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void removeMusicFolder(PluginCall call) {
        String folderId = call.getString("folderId", "");
        runAsync(call, "移除音乐目录失败", () -> {
            JSObject res = libraryManager.removeFolder(folderId);
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void importAudioFile(PluginCall call) {
        ensureComponents();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "handleImportAudioResult");
        } catch (Throwable t) {
            call.reject("无法打开系统音频选择器");
        }
    }

    @ActivityCallback
    private void handleImportAudioResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        runAsync(call, "导入音频失败", () -> {
            JSObject res = libraryManager.importAudioUri(uri);
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void deleteImportedTrack(PluginCall call) {
        String id = call.getString("id", "");
        runAsync(call, "删除音频失败", () -> {
            JSObject res = libraryManager.deleteImportedTrack(id);
            MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
            return res;
        });
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        ensureComponents();
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void playTrack(PluginCall call) {
        ensureComponents();
        String trackId = call.getString("trackId", "");
        MusicPlaybackService.setQueue(libraryManager.getCachedTracks());
        sendServiceAction(MusicPlaybackService.ACTION_PLAY_TRACK, trackId, -1L);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void togglePlayPause(PluginCall call) {
        ensureComponents();
        sendServiceAction(MusicPlaybackService.ACTION_TOGGLE, null, -1L);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        ensureComponents();
        Object raw = call.getData().opt("positionMs");
        long pos = raw instanceof Number ? ((Number) raw).longValue() : 0L;
        sendServiceAction(MusicPlaybackService.ACTION_SEEK, null, pos);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void skipNext(PluginCall call) {
        ensureComponents();
        sendServiceAction(MusicPlaybackService.ACTION_NEXT, null, -1L);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void skipPrev(PluginCall call) {
        ensureComponents();
        sendServiceAction(MusicPlaybackService.ACTION_PREV, null, -1L);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void setPlayMode(PluginCall call) {
        ensureComponents();
        MusicPlaybackService.setPlayMode(call.getString("mode", MusicTrackModel.MODE_ORDER));
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void setLocalVolume(PluginCall call) {
        ensureComponents();
        Double v = call.getDouble("volume", 0.8);
        MusicPlaybackService.setVolume(v != null ? v.floatValue() : 0.8f);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void stopLocalPlayback(PluginCall call) {
        ensureComponents();
        sendServiceAction(MusicPlaybackService.ACTION_STOP, null, -1L);
        call.resolve(MusicPlaybackService.getSnapshot());
    }

    @PluginMethod
    public void getExternalStatus(PluginCall call) {
        ensureComponents();
        call.resolve(externalBridge.getStatusSnapshot());
    }

    @PluginMethod
    public void openNotificationListenerSettings(PluginCall call) {
        ensureComponents();
        JSObject ret = new JSObject();
        ret.put("opened", externalBridge.openNotificationListenerSettings());
        call.resolve(ret);
    }

    @PluginMethod
    public void selectExternalSession(PluginCall call) {
        ensureComponents();
        externalBridge.selectSession(call.getString("packageName", ""));
        call.resolve(externalBridge.getStatusSnapshot());
    }

    @PluginMethod
    public void controlExternal(PluginCall call) {
        ensureComponents();
        String action = call.getString("action", "toggle");
        Object raw = call.getData().opt("positionMs");
        long pos = raw instanceof Number ? ((Number) raw).longValue() : 0L;
        boolean ok = externalBridge.controlExternal(action, pos);
        JSObject ret = externalBridge.getStatusSnapshot();
        ret.put("dispatched", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void setSystemMusicVolume(PluginCall call) {
        ensureComponents();
        Double v = call.getDouble("volume", 0.6);
        float actual = externalBridge.setSystemMusicVolume(v != null ? v.floatValue() : 0.6f);
        JSObject ret = new JSObject();
        ret.put("systemVolume", actual);
        call.resolve(ret);
    }

    @PluginMethod
    public void listInstalledMusicApps(PluginCall call) {
        runAsync(call, "扫描已安装音乐软件失败", () -> {
            JSObject ret = new JSObject();
            ret.put("apps", wakeController.listInstalledMusicApps());
            return ret;
        });
    }

    @PluginMethod
    public void wakeAndPlayExternal(PluginCall call) {
        ensureComponents();
        String pkg = call.getString("packageName", "");
        ExternalLyricCapture.setPreferredPackage(pkg);
        boolean allowCold = Boolean.TRUE.equals(call.getBoolean("allowColdLaunchFallback", true));
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> wakeController.wakeAndPlay(pkg, allowCold, (phase, message, targetPkg) -> {
            JSObject ev = new JSObject();
            ev.put("phase", phase);
            ev.put("message", message);
            ev.put("packageName", targetPkg);
            notifyListeners("externalWakeStateChanged", ev);
        }));
        call.resolve(externalBridge.getStatusSnapshot());
    }

    @PluginMethod
    public void getTrackLyrics(PluginCall call) {
        String trackId = call.getString("trackId", "");
        ensureComponents();
        lyricsExecutor.execute(() -> {
            try {
                call.resolve(libraryManager.getTrackLyrics(trackId));
            } catch (Throwable t) {
                JSObject ret = new JSObject();
                ret.put("found", false);
                ret.put("source", "none");
                ret.put("rawLyrics", "");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void importLyricsForTrack(PluginCall call) {
        ensureComponents();
        pendingLyricTrackId = call.getString("trackId", "");
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "handleImportLyricsResult");
        } catch (Throwable t) {
            call.reject("无法打开歌词文件选择器");
        }
    }

    @ActivityCallback
    private void handleImportLyricsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String trackId = pendingLyricTrackId;
        pendingLyricTrackId = "";
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        runAsync(call, "导入歌词失败", () -> libraryManager.importLyricsForTrack(trackId, uri));
    }

    @PluginMethod
    public void getExternalLiveLyric(PluginCall call) {
        ensureComponents();
        call.resolve(ExternalLyricCapture.getSnapshot());
    }

    @PluginMethod
    public void fetchOnlineLyrics(PluginCall call) {
        ensureComponents();
        String title = call.getString("title", "");
        String artist = call.getString("artist", "");
        Object rawDur = call.getData().opt("durationMs");
        long durationMs = rawDur instanceof Number ? ((Number) rawDur).longValue() : 0L;
        boolean allowNetwork = Boolean.TRUE.equals(call.getBoolean("allowNetwork", true));
        boolean forceRefresh = Boolean.TRUE.equals(call.getBoolean("forceRefresh", false));
        lyricsExecutor.execute(() -> {
            try {
                call.resolve(onlineLyricsFetcher.fetchLyrics(title, artist, durationMs, allowNetwork, forceRefresh));
            } catch (Throwable t) {
                JSObject ret = new JSObject();
                ret.put("found", false);
                ret.put("source", "none");
                ret.put("syncedLyrics", "");
                ret.put("plainLyrics", "");
                ret.put("fromCache", false);
                call.resolve(ret);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        ExternalLyricCapture.setListener(null);
        MusicPlaybackService.setListener(null);
        if (wakeController != null) {
            wakeController.release();
            wakeController = null;
        }
        if (externalBridge != null) {
            externalBridge.release();
            externalBridge = null;
        }
        lyricsExecutor.shutdownNow();
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
