package com.studyworkbench.app.music;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.view.KeyEvent;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.studyworkbench.app.music.MusicTrackModel.ExternalSessionInfo;
import java.io.ByteArrayOutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 外部第三方音乐 App 会话桥接器：
 * - 通过 MediaSessionManager 监听外部活跃会话（严格过滤本应用包名，防捕获自身后台服务造成自环）
 * - 未授「通知使用权」时提供基于 AudioManager.dispatchMediaKeyEvent 的免权限盲控降级
 * - 零读取任何通知文本或消息内容
 */
final class ExternalMediaSessionBridge {
    interface StatusListener {
        void onExternalStatusChanged(JSObject status);
    }

    private static final int COVER_DIM = 144;
    private static WeakReference<ExternalMediaSessionBridge> sInstanceRef = new WeakReference<>(null);

    private final Context appContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AudioManager audioManager;
    private final MediaSessionManager sessionManager;
    private final ComponentName listenerComponent;
    private final Map<String, MediaController> activeControllers = new HashMap<>();
    private final Map<String, MediaController.Callback> controllerCallbacks = new HashMap<>();
    private final Map<String, String> appLabelCache = new HashMap<>();
    private final Map<String, String> coverCache = new HashMap<>();

    private StatusListener statusListener;
    private String selectedPackage = "";
    private boolean sessionsListenerRegistered = false;

    private final MediaSessionManager.OnActiveSessionsChangedListener sessionsChangedListener =
        controllers -> mainHandler.post(() -> {
            syncControllers(controllers);
            emitStatus();
        });

    ExternalMediaSessionBridge(Context context, StatusListener listener) {
        this.appContext = context.getApplicationContext();
        this.statusListener = listener;
        this.audioManager = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
        this.sessionManager = (MediaSessionManager) appContext.getSystemService(Context.MEDIA_SESSION_SERVICE);
        this.listenerComponent = new ComponentName(appContext, MusicSessionListenerService.class);
        sInstanceRef = new WeakReference<>(this);
    }

    static void notifyListenerConnectionChanged(Context context, boolean connected) {
        ExternalMediaSessionBridge inst = sInstanceRef.get();
        if (inst != null) {
            inst.mainHandler.post(() -> {
                if (connected) inst.startListening();
                else inst.clearControllers();
                inst.emitStatus();
            });
        }
    }

    boolean isNotificationListenerEnabled() {
        try {
            String enabled = Settings.Secure.getString(appContext.getContentResolver(), "enabled_notification_listeners");
            if (enabled == null || enabled.isEmpty()) return false;
            String flat = listenerComponent.flattenToString();
            String shortFlat = listenerComponent.flattenToShortString();
            for (String part : enabled.split(":")) {
                if (flat.equalsIgnoreCase(part) || shortFlat.equalsIgnoreCase(part)) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    boolean openNotificationListenerSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            appContext.startActivity(intent);
            return true;
        } catch (Throwable t) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(android.net.Uri.parse("package:" + appContext.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                appContext.startActivity(fallback);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }
    }

    void startListening() {
        if (!isNotificationListenerEnabled() || sessionManager == null) {
            clearControllers();
            return;
        }
        try {
            if (!sessionsListenerRegistered) {
                sessionManager.addOnActiveSessionsChangedListener(sessionsChangedListener, listenerComponent, mainHandler);
                sessionsListenerRegistered = true;
            }
            List<MediaController> list = sessionManager.getActiveSessions(listenerComponent);
            syncControllers(list);
        } catch (SecurityException ignored) {
            clearControllers();
        } catch (Throwable ignored) {}
    }

    void release() {
        statusListener = null;
        if (sessionsListenerRegistered && sessionManager != null) {
            try { sessionManager.removeOnActiveSessionsChangedListener(sessionsChangedListener); } catch (Throwable ignored) {}
            sessionsListenerRegistered = false;
        }
        clearControllers();
    }

    void selectSession(String packageName) {
        selectedPackage = packageName != null ? packageName : "";
        emitStatus();
    }

    boolean hasActiveController(String packageName) {
        if (packageName != null && !packageName.isEmpty()) {
            return activeControllers.containsKey(packageName);
        }
        return !activeControllers.isEmpty();
    }

    boolean isPackagePlaying(String packageName) {
        if (packageName != null && !packageName.isEmpty()) {
            MediaController mc = activeControllers.get(packageName);
            if (mc == null) return false;
            PlaybackState st = mc.getPlaybackState();
            return st != null && st.getState() == PlaybackState.STATE_PLAYING;
        }
        for (MediaController mc : activeControllers.values()) {
            PlaybackState st = mc.getPlaybackState();
            if (st != null && st.getState() == PlaybackState.STATE_PLAYING) return true;
        }
        return false;
    }

    boolean playPackageIfActive(String packageName) {
        if (isNotificationListenerEnabled()) startListening();
        MediaController mc = (packageName != null && !packageName.isEmpty())
            ? activeControllers.get(packageName)
            : resolveSelectedController();
        if (mc == null) return false;
        try {
            if (packageName != null && !packageName.isEmpty()) selectedPackage = packageName;
            mc.getTransportControls().play();
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    void refreshAndEmit() {
        if (isNotificationListenerEnabled()) startListening();
        emitStatus();
    }

    boolean controlExternal(String action, long seekPositionMs) {
        if (isNotificationListenerEnabled()) {
            startListening();
            MediaController target = resolveSelectedController();
            if (target != null) {
                MediaController.TransportControls tc = target.getTransportControls();
                try {
                    switch (action != null ? action : "") {
                        case "play": tc.play(); return true;
                        case "pause": tc.pause(); return true;
                        case "toggle":
                            PlaybackState st = target.getPlaybackState();
                            if (st != null && st.getState() == PlaybackState.STATE_PLAYING) tc.pause();
                            else tc.play();
                            return true;
                        case "next": tc.skipToNext(); return true;
                        case "prev": tc.skipToPrevious(); return true;
                        case "seek": tc.seekTo(Math.max(0L, seekPositionMs)); return true;
                        default: return false;
                    }
                } catch (Throwable ignored) {}
            }
        }
        return dispatchBlindMediaKey(action);
    }

    private boolean dispatchBlindMediaKey(String action) {
        if (audioManager == null || action == null) return false;
        int keyCode;
        switch (action) {
            case "play": keyCode = KeyEvent.KEYCODE_MEDIA_PLAY; break;
            case "pause": keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE; break;
            case "toggle": keyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; break;
            case "next": keyCode = KeyEvent.KEYCODE_MEDIA_NEXT; break;
            case "prev": keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS; break;
            default: return false;
        }
        try {
            long t = SystemClock.uptimeMillis();
            audioManager.dispatchMediaKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, keyCode, 0));
            audioManager.dispatchMediaKeyEvent(new KeyEvent(t, t + 10, KeyEvent.ACTION_UP, keyCode, 0));
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    float getSystemMusicVolume() {
        if (audioManager == null) return 0.6f;
        try {
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return 0.6f;
            return Math.max(0f, Math.min(1f, (float) audioManager.getStreamVolume(AudioManager.STREAM_MUSIC) / max));
        } catch (Throwable t) {
            return 0.6f;
        }
    }

    float setSystemMusicVolume(float ratio) {
        if (audioManager == null) return getSystemMusicVolume();
        try {
            float safe = MusicTrackModel.clampVolume(ratio);
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int target = Math.round(safe * max);
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            return max > 0 ? (float) target / max : safe;
        } catch (Throwable t) {
            return getSystemMusicVolume();
        }
    }

    JSObject getStatusSnapshot() {
        boolean granted = isNotificationListenerEnabled();
        if (granted) startListening();
        JSArray sessionsArr = new JSArray();
        List<ExternalSessionInfo> list = buildSessionInfos();
        for (ExternalSessionInfo info : list) sessionsArr.put(info.toJSObject());

        if (!list.isEmpty()) {
            boolean foundSelected = false;
            for (ExternalSessionInfo info : list) {
                if (info.packageName.equals(selectedPackage)) { foundSelected = true; break; }
            }
            if (!foundSelected) {
                String playingPkg = "";
                for (ExternalSessionInfo info : list) {
                    if (info.isPlaying) { playingPkg = info.packageName; break; }
                }
                selectedPackage = !playingPkg.isEmpty() ? playingPkg : list.get(0).packageName;
            }
        }

        // 同步活跃音乐包名与当前曲目签名给状态栏歌词白名单捕获器
        java.util.Set<String> activePkgs = new java.util.HashSet<>();
        ExternalSessionInfo current = null;
        for (ExternalSessionInfo info : list) {
            activePkgs.add(info.packageName);
            if (info.packageName.equals(selectedPackage)) current = info;
        }
        if (current == null && !list.isEmpty()) current = list.get(0);
        String sig = current != null ? (current.packageName + "|" + current.title + "|" + current.artist) : "";
        ExternalLyricCapture.updateActiveSessionContext(
            activePkgs,
            selectedPackage,
            sig,
            current != null ? current.title : "",
            current != null ? current.artist : "",
            current != null ? current.appName : ""
        );

        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("permissionGranted", granted);
        ret.put("selectedPackage", selectedPackage);
        ret.put("systemVolume", getSystemMusicVolume());
        ret.put("sessions", sessionsArr);
        return ret;
    }

    private void emitStatus() {
        if (statusListener != null) statusListener.onExternalStatusChanged(getStatusSnapshot());
    }

    private MediaController resolveSelectedController() {
        if (!selectedPackage.isEmpty() && activeControllers.containsKey(selectedPackage)) {
            return activeControllers.get(selectedPackage);
        }
        for (MediaController c : activeControllers.values()) {
            PlaybackState st = c.getPlaybackState();
            if (st != null && st.getState() == PlaybackState.STATE_PLAYING) return c;
        }
        for (MediaController c : activeControllers.values()) {
            return c;
        }
        return null;
    }

    private void syncControllers(List<MediaController> list) {
        String selfPkg = appContext.getPackageName();
        Map<String, MediaController> next = new HashMap<>();
        if (list != null) {
            for (MediaController c : list) {
                if (c == null) continue;
                String pkg = c.getPackageName();
                if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg)) continue;
                next.put(pkg, c);
            }
        }

        List<String> toRemove = new ArrayList<>();
        for (String pkg : activeControllers.keySet()) {
            if (!next.containsKey(pkg)) toRemove.add(pkg);
        }
        for (String pkg : toRemove) {
            MediaController old = activeControllers.remove(pkg);
            MediaController.Callback cb = controllerCallbacks.remove(pkg);
            if (old != null && cb != null) {
                try { old.unregisterCallback(cb); } catch (Throwable ignored) {}
            }
        }

        for (Map.Entry<String, MediaController> e : next.entrySet()) {
            String pkg = e.getKey();
            MediaController mc = e.getValue();
            if (activeControllers.containsKey(pkg)) continue;
            MediaController.Callback cb = new MediaController.Callback() {
                @Override public void onPlaybackStateChanged(PlaybackState state) { emitStatus(); }
                @Override public void onMetadataChanged(MediaMetadata metadata) { emitStatus(); }
                @Override public void onSessionDestroyed() {
                    activeControllers.remove(pkg);
                    controllerCallbacks.remove(pkg);
                    emitStatus();
                }
            };
            try {
                mc.registerCallback(cb, mainHandler);
                activeControllers.put(pkg, mc);
                controllerCallbacks.put(pkg, cb);
            } catch (Throwable ignored) {}
        }
    }

    private void clearControllers() {
        for (Map.Entry<String, MediaController> e : activeControllers.entrySet()) {
            MediaController.Callback cb = controllerCallbacks.get(e.getKey());
            if (cb != null) {
                try { e.getValue().unregisterCallback(cb); } catch (Throwable ignored) {}
            }
        }
        activeControllers.clear();
        controllerCallbacks.clear();
        ExternalLyricCapture.clear();
    }

    private List<ExternalSessionInfo> buildSessionInfos() {
        List<ExternalSessionInfo> out = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (Map.Entry<String, MediaController> e : activeControllers.entrySet()) {
            String pkg = e.getKey();
            MediaController mc = e.getValue();
            try {
                MediaMetadata meta = mc.getMetadata();
                PlaybackState st = mc.getPlaybackState();
                String title = meta != null ? firstNonEmpty(meta.getString(MediaMetadata.METADATA_KEY_TITLE), meta.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)) : "";
                String artist = meta != null ? firstNonEmpty(meta.getString(MediaMetadata.METADATA_KEY_ARTIST), meta.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST), meta.getString(MediaMetadata.METADATA_KEY_AUTHOR)) : "";
                long duration = meta != null ? Math.max(0L, meta.getLong(MediaMetadata.METADATA_KEY_DURATION)) : 0L;
                boolean playing = st != null && st.getState() == PlaybackState.STATE_PLAYING;
                long pos = st != null ? Math.max(0L, st.getPosition()) : 0L;
                long actions = st != null ? st.getActions() : 0L;
                boolean canSeek = (actions & PlaybackState.ACTION_SEEK_TO) != 0L && duration > 0L;
                boolean canNext = (actions & PlaybackState.ACTION_SKIP_TO_NEXT) != 0L;
                boolean canPrev = (actions & PlaybackState.ACTION_SKIP_TO_PREVIOUS) != 0L;
                String cover = extractCachedCover(pkg, title, artist, meta);
                out.add(new ExternalSessionInfo(pkg, resolveAppLabel(pkg), title, artist, cover, playing, pos, duration, now, canSeek, canNext, canPrev));
            } catch (Throwable ignored) {}
        }
        return out;
    }

    private String resolveAppLabel(String pkg) {
        String cached = appLabelCache.get(pkg);
        if (cached != null) return cached;
        try {
            PackageManager pm = appContext.getPackageManager();
            CharSequence label = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            String resolved = label != null ? label.toString() : pkg;
            appLabelCache.put(pkg, resolved);
            return resolved;
        } catch (Throwable t) {
            return pkg;
        }
    }

    private String extractCachedCover(String pkg, String title, String artist, MediaMetadata meta) {
        if (meta == null) return "";
        String key = pkg + "|" + title + "|" + artist;
        String cached = coverCache.get(key);
        if (cached != null) return cached;
        Bitmap bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART);
        if (bmp == null) bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_ART);
        if (bmp == null) bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON);
        if (bmp == null || bmp.isRecycled()) return "";
        try {
            int w = bmp.getWidth(), h = bmp.getHeight();
            if (w <= 0 || h <= 0) return "";
            float scale = Math.min(1f, (float) COVER_DIM / Math.max(w, h));
            Bitmap scaled = scale < 1f
                ? Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true)
                : bmp;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, 70, bos);
            if (scaled != bmp) scaled.recycle();
            String url = "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            if (coverCache.size() >= 24) coverCache.clear();
            coverCache.put(key, url);
            return url;
        } catch (Throwable t) {
            return "";
        }
    }

    private static String firstNonEmpty(String... vals) {
        for (String v : vals) {
            if (v != null && !v.trim().isEmpty()) return v.trim();
        }
        return "";
    }
}
