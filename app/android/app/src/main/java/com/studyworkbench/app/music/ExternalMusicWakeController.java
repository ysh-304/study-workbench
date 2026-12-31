package com.studyworkbench.app.music;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.media.AudioManager;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.KeyEvent;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.studyworkbench.app.MainActivity;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 外部音乐 App 发现与三阶唤醒控制器（复刻 OriginOS 控制中心媒体恢复链路）：
 * 1) 活跃 MediaSession 直接 play()
 * 2) MediaBrowserService (RECENT) 连接 + 定向显式 ACTION_MEDIA_BUTTON(KEYCODE_MEDIA_PLAY) 纯后台唤醒
 * 3) 若 1.5s 内未起播且允许冷启，自动拉起目标 App 触发播放并在具备悬浮窗权限时自动切回学习工作台
 */
final class ExternalMusicWakeController {
    interface WakeCallback {
        void onWakePhase(String phase, String message, String packageName);
    }

    private static final class MusicAppCandidate {
        final String packageName;
        final String appName;
        boolean supportsBrowser;
        boolean supportsMediaButton;

        MusicAppCandidate(String packageName, String appName) {
            this.packageName = packageName;
            this.appName = appName;
        }
    }

    private final Context appContext;
    private final ExternalMediaSessionBridge sessionBridge;
    private final AudioManager audioManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger wakeToken = new AtomicInteger(0);
    private MediaBrowser activeBrowser = null;

    ExternalMusicWakeController(Context context, ExternalMediaSessionBridge sessionBridge) {
        this.appContext = context.getApplicationContext();
        this.sessionBridge = sessionBridge;
        this.audioManager = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
    }

    JSArray listInstalledMusicApps() {
        PackageManager pm = appContext.getPackageManager();
        String selfPkg = appContext.getPackageName();
        Map<String, MusicAppCandidate> found = new HashMap<>();

        List<ResolveInfo> browsers = queryServices(pm, "android.media.browse.MediaBrowserService");
        for (ResolveInfo ri : browsers) {
            if (ri.serviceInfo == null) continue;
            String pkg = ri.serviceInfo.packageName;
            if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg)) continue;
            MusicAppCandidate c = getOrCreateCandidate(pm, found, pkg);
            c.supportsBrowser = true;
        }

        List<ResolveInfo> receivers = queryReceivers(pm, new Intent(Intent.ACTION_MEDIA_BUTTON));
        for (ResolveInfo ri : receivers) {
            if (ri.activityInfo == null) continue;
            String pkg = ri.activityInfo.packageName;
            if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg)) continue;
            MusicAppCandidate c = getOrCreateCandidate(pm, found, pkg);
            c.supportsMediaButton = true;
        }

        for (String knownPkg : MusicTrackModel.KNOWN_MUSIC_PACKAGES) {
            if (selfPkg.equals(knownPkg) || found.containsKey(knownPkg)) continue;
            try {
                if (pm.getLaunchIntentForPackage(knownPkg) != null) {
                    getOrCreateCandidate(pm, found, knownPkg);
                }
            } catch (Throwable ignored) {}
        }

        List<MusicAppCandidate> sorted = new ArrayList<>(found.values());
        Collections.sort(sorted, (a, b) -> MusicTrackModel.compareMusicAppPriority(
            a.packageName, a.appName, a.supportsBrowser,
            b.packageName, b.appName, b.supportsBrowser
        ));

        JSArray arr = new JSArray();
        for (MusicAppCandidate c : sorted) {
            JSObject o = new JSObject();
            o.put("packageName", c.packageName);
            o.put("appName", c.appName);
            o.put("supportsBrowser", c.supportsBrowser);
            o.put("supportsMediaButton", c.supportsMediaButton);
            arr.put(o);
        }
        return arr;
    }

    void wakeAndPlay(String rawTargetPkg, boolean allowColdLaunchFallback, WakeCallback callback) {
        final String targetPkg = rawTargetPkg != null ? rawTargetPkg.trim() : "";
        final String label = resolveLabel(targetPkg);
        final int token = wakeToken.incrementAndGet();
        mainHandler.removeCallbacksAndMessages(null);
        disconnectBrowserQuietly();

        // 若本机离线曲库正在播，先暂停防叠音
        try {
            Intent pauseLocal = new Intent(appContext, MusicPlaybackService.class);
            pauseLocal.setAction(MusicPlaybackService.ACTION_PAUSE);
            appContext.startService(pauseLocal);
        } catch (Throwable ignored) {}

        // 第 1 阶：活跃 MediaSession 直接 play()
        if (sessionBridge.playPackageIfActive(targetPkg)) {
            callback.onWakePhase("session-started", "已唤醒「" + label + "」继续播放", targetPkg);
            mainHandler.postDelayed(() -> {
                if (isStale(token)) return;
                sessionBridge.refreshAndEmit();
            }, 350L);
            return;
        }

        // 第 2 阶：纯后台 MediaBrowserService + 定向 ACTION_MEDIA_BUTTON
        callback.onWakePhase("background-trying", "正在纯后台唤醒「" + label + "」…", targetPkg);
        if (!targetPkg.isEmpty()) {
            tryConnectMediaBrowser(targetPkg, token);
            sendExplicitMediaButton(targetPkg, KeyEvent.KEYCODE_MEDIA_PLAY);
        } else {
            dispatchSystemMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY);
        }

        long[] checkDelays = new long[]{500L, 1000L, 1500L};
        for (int i = 0; i < checkDelays.length; i++) {
            final boolean isFinalCheck = (i == checkDelays.length - 1);
            mainHandler.postDelayed(() -> {
                if (isStale(token)) return;
                sessionBridge.refreshAndEmit();
                if (isPlayingNow(targetPkg)) {
                    disconnectBrowserQuietly();
                    callback.onWakePhase("background-started", "已在后台唤醒「" + label + "」并开始播放", targetPkg);
                    wakeToken.incrementAndGet();
                    mainHandler.removeCallbacksAndMessages(null);
                    return;
                }
                if (isFinalCheck) {
                    disconnectBrowserQuietly();
                    runColdLaunchFallback(targetPkg, label, allowColdLaunchFallback, token, callback);
                }
            }, checkDelays[i]);
        }
    }

    private void runColdLaunchFallback(
        String targetPkg, String label, boolean allowColdLaunchFallback, int token, WakeCallback callback
    ) {
        if (isStale(token)) return;
        if (targetPkg.isEmpty()) {
            callback.onWakePhase("blocked-or-idle", "未选择默认音乐软件，请先在上方选择", "");
            return;
        }
        if (!allowColdLaunchFallback) {
            callback.onWakePhase(
                "blocked-or-idle",
                "纯后台唤醒未响应；强制锁机中仅白名单应用可冷启，请将「" + label + "」加入允许应用或开启后台关联启动",
                targetPkg
            );
            return;
        }

        Intent launch = null;
        try {
            launch = appContext.getPackageManager().getLaunchIntentForPackage(targetPkg);
        } catch (Throwable ignored) {}
        if (launch == null) {
            callback.onWakePhase("blocked-or-idle", "未能找到「" + label + "」启动入口", targetPkg);
            return;
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try {
            callback.onWakePhase("cold-launching", "纯后台被系统拦截，正在拉起「" + label + "」起播…", targetPkg);
            appContext.startActivity(launch);
        } catch (Throwable t) {
            callback.onWakePhase("blocked-or-idle", "无法拉起「" + label + "」", targetPkg);
            return;
        }

        mainHandler.postDelayed(() -> {
            if (isStale(token)) return;
            sessionBridge.refreshAndEmit();
            if (!sessionBridge.playPackageIfActive(targetPkg)) {
                sendExplicitMediaButton(targetPkg, KeyEvent.KEYCODE_MEDIA_PLAY);
            }
        }, 700L);

        mainHandler.postDelayed(() -> {
            if (isStale(token)) return;
            sessionBridge.refreshAndEmit();
            if (!isPlayingNow(targetPkg)) {
                if (!sessionBridge.playPackageIfActive(targetPkg)) {
                    dispatchSystemMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY);
                }
            }
        }, 1250L);

        mainHandler.postDelayed(() -> {
            if (isStale(token)) return;
            sessionBridge.refreshAndEmit();
            boolean canReturn = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || Settings.canDrawOverlays(appContext);
            if (canReturn) {
                try {
                    Intent back = new Intent(appContext, MainActivity.class);
                    back.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    );
                    appContext.startActivity(back);
                    callback.onWakePhase("cold-returned", "已拉起「" + label + "」并自动返回自习室", targetPkg);
                    return;
                } catch (Throwable ignored) {}
            }
            callback.onWakePhase(
                "cold-manual-return",
                "已拉起「" + label + "」，授予「悬浮窗权限」后下次可自动切回",
                targetPkg
            );
        }, 1750L);
    }

    private void tryConnectMediaBrowser(String targetPkg, int token) {
        ComponentName serviceComp = findMediaBrowserService(targetPkg);
        if (serviceComp == null) return;
        Bundle hints = new Bundle();
        hints.putBoolean("android.service.media.extra.RECENT", true);
        try {
            final MediaBrowser[] holder = new MediaBrowser[1];
            MediaBrowser.ConnectionCallback cb = new MediaBrowser.ConnectionCallback() {
                @Override
                public void onConnected() {
                    if (isStale(token) || holder[0] == null) return;
                    try {
                        MediaController mc = new MediaController(appContext, holder[0].getSessionToken());
                        mc.getTransportControls().play();
                    } catch (Throwable ignored) {}
                    mainHandler.postDelayed(() -> {
                        if (!isStale(token)) disconnectBrowserQuietly();
                    }, 600L);
                }

                @Override
                public void onConnectionFailed() {
                    if (!isStale(token)) disconnectBrowserQuietly();
                }

                @Override
                public void onConnectionSuspended() {
                    if (!isStale(token)) disconnectBrowserQuietly();
                }
            };
            MediaBrowser browser = new MediaBrowser(appContext, serviceComp, cb, hints);
            holder[0] = browser;
            activeBrowser = browser;
            browser.connect();
        } catch (Throwable ignored) {
            disconnectBrowserQuietly();
        }
    }

    private ComponentName findMediaBrowserService(String targetPkg) {
        try {
            Intent q = new Intent("android.media.browse.MediaBrowserService").setPackage(targetPkg);
            List<ResolveInfo> list = appContext.getPackageManager().queryIntentServices(q, 0);
            if (list != null && !list.isEmpty() && list.get(0).serviceInfo != null) {
                return new ComponentName(list.get(0).serviceInfo.packageName, list.get(0).serviceInfo.name);
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void sendExplicitMediaButton(String targetPkg, int keyCode) {
        try {
            PackageManager pm = appContext.getPackageManager();
            Intent q = new Intent(Intent.ACTION_MEDIA_BUTTON).setPackage(targetPkg);
            List<ResolveInfo> receivers = pm.queryBroadcastReceivers(q, 0);
            long t = SystemClock.uptimeMillis();
            if (receivers != null && !receivers.isEmpty()) {
                for (ResolveInfo ri : receivers) {
                    if (ri.activityInfo == null) continue;
                    ComponentName cn = new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name);
                    sendKeyBroadcast(cn, t, KeyEvent.ACTION_DOWN, keyCode);
                    sendKeyBroadcast(cn, t + 10, KeyEvent.ACTION_UP, keyCode);
                }
                return;
            }
            Intent down = new Intent(Intent.ACTION_MEDIA_BUTTON).setPackage(targetPkg)
                .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
                .putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(t, t, KeyEvent.ACTION_DOWN, keyCode, 0));
            Intent up = new Intent(Intent.ACTION_MEDIA_BUTTON).setPackage(targetPkg)
                .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
                .putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(t, t + 10, KeyEvent.ACTION_UP, keyCode, 0));
            appContext.sendBroadcast(down);
            appContext.sendBroadcast(up);
        } catch (Throwable ignored) {}
    }

    private void sendKeyBroadcast(ComponentName cn, long t, int action, int keyCode) {
        Intent i = new Intent(Intent.ACTION_MEDIA_BUTTON)
            .setComponent(cn)
            .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
            .putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(t, t, action, keyCode, 0));
        appContext.sendBroadcast(i);
    }

    private void dispatchSystemMediaKey(int keyCode) {
        if (audioManager == null) return;
        try {
            long t = SystemClock.uptimeMillis();
            audioManager.dispatchMediaKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, keyCode, 0));
            audioManager.dispatchMediaKeyEvent(new KeyEvent(t, t + 10, KeyEvent.ACTION_UP, keyCode, 0));
        } catch (Throwable ignored) {}
    }

    private boolean isPlayingNow(String targetPkg) {
        if (sessionBridge.isPackagePlaying(targetPkg)) return true;
        try {
            return audioManager != null && audioManager.isMusicActive();
        } catch (Throwable t) {
            return false;
        }
    }

    private boolean isStale(int token) {
        return wakeToken.get() != token;
    }

    private void disconnectBrowserQuietly() {
        if (activeBrowser != null) {
            try { activeBrowser.disconnect(); } catch (Throwable ignored) {}
            activeBrowser = null;
        }
    }

    private MusicAppCandidate getOrCreateCandidate(PackageManager pm, Map<String, MusicAppCandidate> map, String pkg) {
        MusicAppCandidate existing = map.get(pkg);
        if (existing != null) return existing;
        String label = pkg;
        try {
            CharSequence cs = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            if (cs != null && cs.length() > 0) label = cs.toString();
        } catch (Throwable ignored) {}
        MusicAppCandidate created = new MusicAppCandidate(pkg, label);
        map.put(pkg, created);
        return created;
    }

    private String resolveLabel(String pkg) {
        if (pkg == null || pkg.isEmpty()) return "外部音乐";
        try {
            PackageManager pm = appContext.getPackageManager();
            CharSequence cs = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            return cs != null && cs.length() > 0 ? cs.toString() : pkg;
        } catch (Throwable t) {
            return pkg;
        }
    }

    private List<ResolveInfo> queryServices(PackageManager pm, String action) {
        try {
            List<ResolveInfo> list = pm.queryIntentServices(new Intent(action), 0);
            return list != null ? list : Collections.emptyList();
        } catch (Throwable t) {
            return Collections.emptyList();
        }
    }

    private List<ResolveInfo> queryReceivers(PackageManager pm, Intent intent) {
        try {
            List<ResolveInfo> list = pm.queryBroadcastReceivers(intent, 0);
            return list != null ? list : Collections.emptyList();
        } catch (Throwable t) {
            return Collections.emptyList();
        }
    }

    void release() {
        wakeToken.incrementAndGet();
        mainHandler.removeCallbacksAndMessages(null);
        disconnectBrowserQuietly();
    }
}
