package com.studyworkbench.app.music;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import com.getcapacitor.JSObject;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 外部音乐软件「状态栏歌词」白名单实时捕获器：
 * - 严格隐私边界：仅允许白名单内的音乐 App 包名（已知主流播放器 / 活跃 MediaSession 包名 / 用户选定默认音乐包名）；
 * - 微信、QQ、短信、系统等一切非音乐通知在第一行直接 return，零接触 sbn.getNotification() 任何字段。
 */
public final class ExternalLyricCapture {
    public interface LyricListener {
        void onExternalLyricChanged(JSObject snapshot);
    }

    static final int FLAG_ALWAYS_SHOW_TICKER = 0x01000000;
    static final int FLAG_ONLY_UPDATE_TICKER = 0x02000000;
    private static final int MAX_LYRIC_LINE_LEN = 180;

    private static final Object LOCK = new Object();
    private static LyricListener sListener;
    private static Set<String> sActivePackages = new HashSet<>();
    private static String sPreferredPackage = "";
    private static String sCurrentTrackSig = "";
    private static String sCurrentTitle = "";
    private static String sCurrentArtist = "";
    private static String sCurrentAppLabel = "";
    private static String sCurrentLine = "";
    private static String sPreviousLine = "";
    private static String sLinePackage = "";
    private static long sUpdatedAtWallMs = 0L;

    private ExternalLyricCapture() {}

    /** 纯静态白名单校验（供 JVM 单测覆盖）：非音乐包名与自身包名一律返回 false */
    public static boolean isAllowedMusicPackage(
        String pkg, String selfPkg, Set<String> activePackages, String preferredPkg
    ) {
        if (pkg == null) return false;
        String clean = pkg.trim();
        if (clean.isEmpty()) return false;
        if (selfPkg != null && clean.equals(selfPkg)) return false;
        if (MusicTrackModel.isKnownMusicPackage(clean)) return true;
        if (activePackages != null && activePackages.contains(clean)) return true;
        return preferredPkg != null && !preferredPkg.trim().isEmpty() && clean.equals(preferredPkg.trim());
    }

    /** 过滤歌名/歌手/应用名/URL/占位文案，避免将普通通知标题误当作歌词 */
    public static String sanitizeLiveLyricLine(
        String raw, String currentTitle, String currentArtist, String appLabel
    ) {
        if (raw == null) return "";
        String cleaned = raw.replace('\r', ' ').replace('\n', ' ').replace('\t', ' ').trim();
        cleaned = cleaned.replaceAll("\\s{2,}", " ");
        if (cleaned.isEmpty() || cleaned.length() > MAX_LYRIC_LINE_LEN) return "";

        String lower = cleaned.toLowerCase(Locale.ROOT);
        if (lower.contains("http://") || lower.contains("https://")) return "";
        if ("正在播放".equals(cleaned) || "点击打开".equals(cleaned) || "通知栏".equals(cleaned)
            || "已暂停".equals(cleaned) || "playing".equals(lower) || "paused".equals(lower)) {
            return "";
        }

        String norm = normalizeCompare(cleaned);
        if (norm.isEmpty()) return "";
        if (matchesMetadata(norm, currentTitle, currentArtist, appLabel)) return "";
        return cleaned;
    }

    private static boolean matchesMetadata(String normLine, String title, String artist, String appLabel) {
        String nt = normalizeCompare(title);
        String na = normalizeCompare(artist);
        String nl = normalizeCompare(appLabel);
        if (!nt.isEmpty() && normLine.equals(nt)) return true;
        if (!na.isEmpty() && normLine.equals(na)) return true;
        if (!nl.isEmpty() && normLine.equals(nl)) return true;
        if (!nt.isEmpty() && !na.isEmpty()) {
            if (normLine.equals(nt + na) || normLine.equals(na + nt)) return true;
        }
        return false;
    }

    private static String normalizeCompare(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT)
            .replaceAll("[\\s\\-–—·•|/\\\\:：()（）]+", "")
            .trim();
    }

    static void setListener(LyricListener listener) {
        synchronized (LOCK) {
            sListener = listener;
        }
    }

    static void setPreferredPackage(String pkg) {
        synchronized (LOCK) {
            sPreferredPackage = pkg != null ? pkg.trim() : "";
        }
    }

    static void updateActiveSessionContext(
        Set<String> activePkgs, String preferredPkg, String trackSignature,
        String title, String artist, String appLabel
    ) {
        LyricListener notify = null;
        JSObject snap = null;
        synchronized (LOCK) {
            sActivePackages = activePkgs != null ? new HashSet<>(activePkgs) : new HashSet<>();
            if (preferredPkg != null && !preferredPkg.trim().isEmpty()) {
                sPreferredPackage = preferredPkg.trim();
            }
            String nextSig = trackSignature != null ? trackSignature : "";
            boolean trackChanged = !nextSig.equals(sCurrentTrackSig);
            sCurrentTrackSig = nextSig;
            sCurrentTitle = title != null ? title : "";
            sCurrentArtist = artist != null ? artist : "";
            sCurrentAppLabel = appLabel != null ? appLabel : "";
            if (trackChanged) {
                sCurrentLine = "";
                sPreviousLine = "";
                sLinePackage = "";
                sUpdatedAtWallMs = System.currentTimeMillis();
                notify = sListener;
                if (notify != null) snap = buildSnapshotLocked();
            }
        }
        if (notify != null && snap != null) notify.onExternalLyricChanged(snap);
    }

    static void clear() {
        LyricListener notify;
        JSObject snap;
        synchronized (LOCK) {
            sCurrentLine = "";
            sPreviousLine = "";
            sLinePackage = "";
            sUpdatedAtWallMs = System.currentTimeMillis();
            notify = sListener;
            snap = notify != null ? buildSnapshotLocked() : null;
        }
        if (notify != null && snap != null) notify.onExternalLyricChanged(snap);
    }

    static void handleNotificationPosted(String selfPkg, StatusBarNotification sbn) {
        if (sbn == null) return;
        // 严格白名单拦截：非音乐 App 通知绝不调用 getNotification() 读取任何字段
        String pkg = sbn.getPackageName();
        String title;
        String artist;
        String appLabel;
        synchronized (LOCK) {
            if (!isAllowedMusicPackage(pkg, selfPkg, sActivePackages, sPreferredPackage)) return;
            title = sCurrentTitle;
            artist = sCurrentArtist;
            appLabel = sCurrentAppLabel;
        }

        Notification n = sbn.getNotification();
        if (n == null) return;
        String candidate = extractCandidateFromNotification(n);
        String line = sanitizeLiveLyricLine(candidate, title, artist, appLabel);
        if (line.isEmpty()) return;

        LyricListener notify = null;
        JSObject snap = null;
        synchronized (LOCK) {
            if (!line.equals(sCurrentLine)) {
                if (!sCurrentLine.isEmpty()) sPreviousLine = sCurrentLine;
                sCurrentLine = line;
                sLinePackage = pkg;
                sUpdatedAtWallMs = System.currentTimeMillis();
                notify = sListener;
                if (notify != null) snap = buildSnapshotLocked();
            }
        }
        if (notify != null && snap != null) notify.onExternalLyricChanged(snap);
    }

    static void handleNotificationRemoved(String selfPkg, StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        LyricListener notify = null;
        JSObject snap = null;
        synchronized (LOCK) {
            if (!isAllowedMusicPackage(pkg, selfPkg, sActivePackages, sPreferredPackage)) return;
            if (pkg.equals(sLinePackage) && !sActivePackages.contains(pkg)) {
                sCurrentLine = "";
                sPreviousLine = "";
                sLinePackage = "";
                sUpdatedAtWallMs = System.currentTimeMillis();
                notify = sListener;
                if (notify != null) snap = buildSnapshotLocked();
            }
        }
        if (notify != null && snap != null) notify.onExternalLyricChanged(snap);
    }

    private static String extractCandidateFromNotification(Notification n) {
        Bundle extras = n.extras;
        boolean hasTickerFlag = (n.flags & (FLAG_ALWAYS_SHOW_TICKER | FLAG_ONLY_UPDATE_TICKER)) != 0;
        if (hasTickerFlag) {
            if (n.tickerText != null && n.tickerText.length() > 0) return n.tickerText.toString();
            if (extras != null) {
                CharSequence t = extras.getCharSequence("ticker");
                if (t != null && t.length() > 0) return t.toString();
            }
        }
        boolean isOngoing = (n.flags & Notification.FLAG_ONGOING_EVENT) != 0;
        if (isOngoing && n.tickerText != null && n.tickerText.length() > 0) {
            return n.tickerText.toString();
        }
        if (extras != null) {
            CharSequence l1 = extras.getCharSequence("lyric");
            if (l1 != null && l1.length() > 0) return l1.toString();
            CharSequence l2 = extras.getCharSequence("lyrics");
            if (l2 != null && l2.length() > 0) return l2.toString();
        }
        return "";
    }

    static JSObject getSnapshot() {
        synchronized (LOCK) {
            return buildSnapshotLocked();
        }
    }

    private static JSObject buildSnapshotLocked() {
        JSObject o = new JSObject();
        o.put("packageName", sLinePackage);
        o.put("line", sCurrentLine);
        o.put("previousLine", sPreviousLine);
        o.put("updatedAtWallMs", sUpdatedAtWallMs);
        return o;
    }
}