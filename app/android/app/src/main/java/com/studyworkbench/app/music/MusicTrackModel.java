package com.studyworkbench.app.music;

import com.getcapacitor.JSObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONObject;

/**
 * 音乐播放器纯数据模型与跨端契约工具类（纯 JDK，便于 JVM 单测）。
 */
public final class MusicTrackModel {
    public static final String MODE_ORDER = "order";
    public static final String MODE_SINGLE = "single";
    public static final String MODE_SHUFFLE = "shuffle";

    private static final Set<String> AUDIO_EXTS = new HashSet<>(Arrays.asList(
        "mp3", "flac", "m4a", "aac", "wav", "ogg", "opus", "wma", "amr", "3gp"
    ));

    static final Set<String> KNOWN_MUSIC_PACKAGES = new HashSet<>(Arrays.asList(
        "com.netease.cloudmusic",
        "com.netease.cloudmusic.pad",
        "com.netease.cloudmusic.lite",
        "com.tencent.qqmusic",
        "com.tencent.qqmusicpad",
        "com.luna.music",
        "com.kugou.android",
        "cn.kuwo.player",
        "com.apple.android.music",
        "com.spotify.music",
        "com.android.bbkmusic",
        "com.miui.player",
        "com.heytap.music",
        "com.huawei.music",
        "com.salt.music",
        "com.maxmpz.audioplayer",
        "com.google.android.apps.youtube.music",
        "tv.danmaku.bili",
        "com.ximalaya.ting.android"
    ));

    public static boolean isKnownMusicPackage(String pkg) {
        return pkg != null && KNOWN_MUSIC_PACKAGES.contains(pkg.trim());
    }

    /** 音乐 App 排序优先级：已知主流音乐 App > 支持 MediaBrowserService > 名称字典序 */
    public static int compareMusicAppPriority(
        String pkgA, String nameA, boolean browserA,
        String pkgB, String nameB, boolean browserB
    ) {
        boolean knownA = isKnownMusicPackage(pkgA);
        boolean knownB = isKnownMusicPackage(pkgB);
        if (knownA != knownB) return knownA ? -1 : 1;
        if (browserA != browserB) return browserA ? -1 : 1;
        return safe(nameA).compareToIgnoreCase(safe(nameB));
    }

    private MusicTrackModel() {}

    public static final class MusicTrack {
        public final String id;
        public final String title;
        public final String artist;
        public final String album;
        public final long durationMs;
        public final String uri;
        public final String source;
        public final String folderId;
        public final String coverDataUrl;
        public final String coverFileName;
        public final long sizeBytes;
        public final String lrcUri;

        public MusicTrack(
            String id, String title, String artist, String album, long durationMs,
            String uri, String source, String folderId, String coverDataUrl,
            String coverFileName, long sizeBytes
        ) {
            this(id, title, artist, album, durationMs, uri, source, folderId, coverDataUrl, coverFileName, sizeBytes, "");
        }

        public MusicTrack(
            String id, String title, String artist, String album, long durationMs,
            String uri, String source, String folderId, String coverDataUrl,
            String coverFileName, long sizeBytes, String lrcUri
        ) {
            this.id = safe(id);
            this.title = safe(title);
            this.artist = safe(artist);
            this.album = safe(album);
            this.durationMs = Math.max(0L, durationMs);
            this.uri = safe(uri);
            this.source = "imported".equals(source) ? "imported" : "folder";
            this.folderId = safe(folderId);
            this.coverDataUrl = safe(coverDataUrl);
            this.coverFileName = safe(coverFileName);
            this.sizeBytes = Math.max(0L, sizeBytes);
            this.lrcUri = safe(lrcUri);
        }

        public JSObject toJSObject() {
            JSObject o = new JSObject();
            o.put("id", id);
            o.put("title", title);
            o.put("artist", artist);
            o.put("album", album);
            o.put("durationMs", durationMs);
            o.put("uri", uri);
            o.put("source", source);
            o.put("folderId", folderId);
            o.put("coverDataUrl", coverDataUrl);
            o.put("sizeBytes", sizeBytes);
            o.put("hasLrc", !lrcUri.isEmpty());
            return o;
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id);
                o.put("title", title);
                o.put("artist", artist);
                o.put("album", album);
                o.put("durationMs", durationMs);
                o.put("uri", uri);
                o.put("source", source);
                o.put("folderId", folderId);
                o.put("coverFileName", coverFileName);
                o.put("sizeBytes", sizeBytes);
                o.put("lrcUri", lrcUri);
            } catch (Throwable ignored) {}
            return o;
        }

        public static MusicTrack fromJson(JSONObject o, String coverDataUrl) {
            if (o == null) return null;
            String id = o.optString("id", "");
            String uri = o.optString("uri", "");
            if (id.isEmpty() || uri.isEmpty()) return null;
            return new MusicTrack(
                id,
                o.optString("title", "未知曲目"),
                o.optString("artist", ""),
                o.optString("album", ""),
                o.optLong("durationMs", 0L),
                uri,
                o.optString("source", "folder"),
                o.optString("folderId", ""),
                coverDataUrl != null ? coverDataUrl : "",
                o.optString("coverFileName", ""),
                o.optLong("sizeBytes", 0L),
                o.optString("lrcUri", "")
            );
        }
    }

    public static final class MusicFolderBinding {
        public final String folderId;
        public final String treeUri;
        public final String displayName;
        public int itemCount;
        public long lastScannedAt;

        public MusicFolderBinding(String folderId, String treeUri, String displayName, int itemCount, long lastScannedAt) {
            this.folderId = safe(folderId);
            this.treeUri = safe(treeUri);
            this.displayName = safe(displayName);
            this.itemCount = Math.max(0, itemCount);
            this.lastScannedAt = Math.max(0L, lastScannedAt);
        }

        public JSObject toJSObject() {
            JSObject o = new JSObject();
            o.put("folderId", folderId);
            o.put("displayName", displayName);
            o.put("itemCount", itemCount);
            o.put("lastScannedAt", lastScannedAt);
            return o;
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("folderId", folderId);
                o.put("treeUri", treeUri);
                o.put("displayName", displayName);
                o.put("itemCount", itemCount);
                o.put("lastScannedAt", lastScannedAt);
            } catch (Throwable ignored) {}
            return o;
        }

        public static MusicFolderBinding fromJson(JSONObject o) {
            if (o == null) return null;
            String id = o.optString("folderId", "");
            String uri = o.optString("treeUri", "");
            if (id.isEmpty() || uri.isEmpty()) return null;
            return new MusicFolderBinding(
                id,
                uri,
                o.optString("displayName", "音乐目录"),
                o.optInt("itemCount", 0),
                o.optLong("lastScannedAt", 0L)
            );
        }
    }

    public static final class ExternalSessionInfo {
        public final String packageName;
        public final String appName;
        public final String title;
        public final String artist;
        public final String coverDataUrl;
        public final boolean isPlaying;
        public final long positionMs;
        public final long durationMs;
        public final long updatedAtWallMs;
        public final boolean canSeek;
        public final boolean canSkipNext;
        public final boolean canSkipPrev;

        public ExternalSessionInfo(
            String packageName, String appName, String title, String artist, String coverDataUrl,
            boolean isPlaying, long positionMs, long durationMs, long updatedAtWallMs,
            boolean canSeek, boolean canSkipNext, boolean canSkipPrev
        ) {
            this.packageName = safe(packageName);
            this.appName = safe(appName);
            this.title = safe(title);
            this.artist = safe(artist);
            this.coverDataUrl = safe(coverDataUrl);
            this.isPlaying = isPlaying;
            this.positionMs = Math.max(0L, positionMs);
            this.durationMs = Math.max(0L, durationMs);
            this.updatedAtWallMs = updatedAtWallMs;
            this.canSeek = canSeek;
            this.canSkipNext = canSkipNext;
            this.canSkipPrev = canSkipPrev;
        }

        public JSObject toJSObject() {
            JSObject o = new JSObject();
            o.put("packageName", packageName);
            o.put("appName", appName);
            o.put("title", title);
            o.put("artist", artist);
            o.put("coverDataUrl", coverDataUrl);
            o.put("isPlaying", isPlaying);
            o.put("positionMs", positionMs);
            o.put("durationMs", durationMs);
            o.put("updatedAtWallMs", updatedAtWallMs);
            o.put("canSeek", canSeek);
            o.put("canSkipNext", canSkipNext);
            o.put("canSkipPrev", canSkipPrev);
            return o;
        }
    }

    public static boolean isSupportedAudioFile(String name, String mime) {
        String lowerMime = safe(mime).toLowerCase(Locale.ROOT);
        String ext = extensionOf(name);
        if ("webm".equals(ext)) {
            return lowerMime.startsWith("audio/");
        }
        if (AUDIO_EXTS.contains(ext)) {
            return !lowerMime.startsWith("video/");
        }
        return lowerMime.startsWith("audio/");
    }

    public static String extensionOf(String name) {
        String clean = safe(name).trim();
        int slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
        if (slash >= 0) clean = clean.substring(slash + 1);
        int dot = clean.lastIndexOf('.');
        if (dot <= 0 || dot >= clean.length() - 1) return "";
        return clean.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    public static String stripAudioExtension(String name) {
        String clean = safe(name).trim();
        int slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
        if (slash >= 0) clean = clean.substring(slash + 1);
        int dot = clean.lastIndexOf('.');
        if (dot > 0) clean = clean.substring(0, dot);
        return clean.trim();
    }

    public static String extractSafeAudioExt(String name, String mime) {
        String ext = extensionOf(name);
        if (AUDIO_EXTS.contains(ext)) return "." + ext;
        String lowerMime = safe(mime).toLowerCase(Locale.ROOT);
        if (lowerMime.contains("flac")) return ".flac";
        if (lowerMime.contains("mp4") || lowerMime.contains("m4a") || lowerMime.contains("aac")) return ".m4a";
        if (lowerMime.contains("ogg") || lowerMime.contains("opus")) return ".ogg";
        if (lowerMime.contains("wav")) return ".wav";
        return ".mp3";
    }

    /** 解析 `"歌手 - 歌名.mp3"`，返回 `{ artist, title }` */
    public static String[] parseArtistTitleFromFilename(String name) {
        String base = stripAudioExtension(name);
        if (base.isEmpty()) return new String[]{"", "未知曲目"};
        int sep = base.indexOf(" - ");
        if (sep > 0 && sep + 3 < base.length()) {
            String artist = base.substring(0, sep).trim();
            String title = base.substring(sep + 3).trim();
            if (!artist.isEmpty() && !title.isEmpty()) {
                return new String[]{artist, title};
            }
        }
        return new String[]{"", base};
    }

    public static String normalizePlayMode(String raw) {
        if (MODE_SINGLE.equals(raw)) return MODE_SINGLE;
        if (MODE_SHUFFLE.equals(raw)) return MODE_SHUFFLE;
        return MODE_ORDER;
    }

    public static int computeNextIndex(
        int currentIndex, int size, String playMode, int direction, boolean autoAdvance, int randomPick
    ) {
        if (size <= 0) return -1;
        if (size == 1) return 0;
        String mode = normalizePlayMode(playMode);
        if (autoAdvance && MODE_SINGLE.equals(mode)) {
            return Math.max(0, Math.min(size - 1, currentIndex));
        }
        if (MODE_SHUFFLE.equals(mode)) {
            int candidate = Math.floorMod(randomPick, size);
            if (candidate == currentIndex) {
                candidate = (candidate + 1) % size;
            }
            return candidate;
        }
        int step = direction < 0 ? -1 : 1;
        int base = currentIndex < 0 ? 0 : currentIndex;
        return Math.floorMod(base + step, size);
    }

    public static float clampVolume(float vol) {
        if (Float.isNaN(vol) || Float.isInfinite(vol)) return 0.8f;
        return Math.max(0f, Math.min(1f, vol));
    }

    public static long clampPosition(long pos, long duration) {
        long safePos = Math.max(0L, pos);
        if (duration > 0L) return Math.min(safePos, duration);
        return safePos;
    }

    public static String stableHash(String input, int length) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(safe(input).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
            return sb.substring(0, Math.min(length, sb.length()));
        } catch (Throwable t) {
            return Integer.toHexString(safe(input).hashCode());
        }
    }

    private static String safe(String s) {
        return s == null ? "" : s;
    }
}
