package com.studyworkbench.app.music;

import android.content.Context;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 外部音乐联网 LRC 歌词获取与本地缓存器：
 * - 严格仅访问硬编码 HTTPS 主机（lrclib.net、music.163.com），响应上限 512 KB，超时 4.5s
 * - 磁盘 LRU 缓存 200 首；内存负缓存 10 分钟；受前端 onlineLyricsEnabled 开关控制
 */
public final class OnlineLyricsFetcher {
    private static final int TIMEOUT_MS = 4500;
    private static final int MAX_RESPONSE_BYTES = 512 * 1024;
    private static final int MAX_CACHE_FILES = 200;
    private static final long NEGATIVE_CACHE_TTL_MS = 10L * 60L * 1000L;
    private static final String USER_AGENT = "StudyWorkbench/0.7.0 (Android)";
    private static final Pattern LRC_TIME_RE = Pattern.compile("^(\\[\\d{1,2}:\\d{2}(?:[.:]\\d{1,3})?\\])(.*)$");

    private final File cacheDir;
    private final Map<String, Long> negativeCache = new HashMap<>();

    OnlineLyricsFetcher(Context context) {
        this.cacheDir = new File(context.getApplicationContext().getFilesDir(), "music_lyrics_cache");
        if (!cacheDir.exists()) cacheDir.mkdirs();
    }

    JSObject fetchLyrics(String rawTitle, String rawArtist, long durationMs, boolean allowNetwork, boolean forceRefresh) {
        String title = rawTitle != null ? rawTitle.trim() : "";
        String artist = rawArtist != null ? rawArtist.trim() : "";
        if (title.isEmpty()) return emptyResult(false);

        String cacheKey = MusicTrackModel.stableHash(normText(title) + "|" + normText(artist), 16);
        File cacheFile = new File(cacheDir, cacheKey + ".json");

        if (!forceRefresh && cacheFile.exists() && cacheFile.isFile()) {
            JSObject cached = readCacheFile(cacheFile);
            if (cached != null) return cached;
        }
        if (!allowNetwork) return emptyResult(false);

        long now = System.currentTimeMillis();
        synchronized (negativeCache) {
            if (!forceRefresh) {
                Long failedAt = negativeCache.get(cacheKey);
                if (failedAt != null && now - failedAt < NEGATIVE_CACHE_TTL_MS) {
                    return emptyResult(false);
                }
            }
        }

        long durationSec = durationMs > 0L ? Math.round(durationMs / 1000.0) : 0L;
        LyricHit hit = fetchFromLrclib(title, artist, durationSec);
        if (hit == null || hit.syncedLyrics.isEmpty()) {
            LyricHit ne = fetchFromNetease(title, artist, durationMs);
            if (ne != null && (!ne.syncedLyrics.isEmpty() || hit == null)) {
                hit = ne;
            }
        }

        if (hit != null && (!hit.syncedLyrics.isEmpty() || !hit.plainLyrics.isEmpty())) {
            writeCacheFile(cacheFile, hit);
            pruneCacheDir();
            synchronized (negativeCache) { negativeCache.remove(cacheKey); }
            return hit.toJSObject(false);
        }

        synchronized (negativeCache) {
            if (negativeCache.size() >= 200) negativeCache.clear();
            negativeCache.put(cacheKey, now);
        }
        return emptyResult(false);
    }

    private LyricHit fetchFromLrclib(String title, String artist, long durationSec) {
        LyricHit plainFallback = null;
        try {
            StringBuilder getUrl = new StringBuilder("https://lrclib.net/api/get?track_name=")
                .append(urlEncode(title));
            if (!artist.isEmpty()) getUrl.append("&artist_name=").append(urlEncode(artist));
            if (durationSec > 0L) getUrl.append("&duration=").append(durationSec);
            String body = httpGetHttpsOnly(getUrl.toString());
            if (body != null && body.startsWith("{")) {
                JSONObject o = new JSONObject(body);
                String synced = optTrimmed(o, "syncedLyrics");
                String plain = optTrimmed(o, "plainLyrics");
                if (!synced.isEmpty()) return new LyricHit("online-lrclib", synced, plain);
                if (!plain.isEmpty()) plainFallback = new LyricHit("online-lrclib", "", plain);
            }
        } catch (Throwable ignored) {}

        try {
            StringBuilder searchUrl = new StringBuilder("https://lrclib.net/api/search?track_name=")
                .append(urlEncode(title));
            if (!artist.isEmpty()) searchUrl.append("&artist_name=").append(urlEncode(artist));
            String body = httpGetHttpsOnly(searchUrl.toString());
            if (body != null && body.startsWith("[")) {
                JSONArray arr = new JSONArray(body);
                JSONObject best = pickBestLrclibCandidate(arr, title, durationSec);
                if (best != null) {
                    String synced = optTrimmed(best, "syncedLyrics");
                    String plain = optTrimmed(best, "plainLyrics");
                    if (!synced.isEmpty()) return new LyricHit("online-lrclib", synced, plain);
                    if (!plain.isEmpty() && plainFallback == null) {
                        plainFallback = new LyricHit("online-lrclib", "", plain);
                    }
                }
            }
        } catch (Throwable ignored) {}
        return plainFallback;
    }

    private LyricHit fetchFromNetease(String title, String artist, long durationMs) {
        try {
            String query = artist.isEmpty() ? title : (title + " " + artist);
            String searchUrl = "https://music.163.com/api/search/get?type=1&limit=5&s=" + urlEncode(query);
            String searchBody = httpGetHttpsOnly(searchUrl);
            if (searchBody == null || !searchBody.startsWith("{")) return null;
            JSONObject root = new JSONObject(searchBody);
            JSONObject result = root.optJSONObject("result");
            JSONArray songs = result != null ? result.optJSONArray("songs") : null;
            if (songs == null || songs.length() == 0) return null;

            long bestId = pickBestNeteaseSongId(songs, title, durationMs);
            if (bestId <= 0L) return null;

            String lyricUrl = "https://music.163.com/api/song/lyric?id=" + bestId + "&lv=1&tv=1";
            String lyricBody = httpGetHttpsOnly(lyricUrl);
            if (lyricBody == null || !lyricBody.startsWith("{")) return null;
            JSONObject lyrRoot = new JSONObject(lyricBody);
            JSONObject lrcObj = lyrRoot.optJSONObject("lrc");
            JSONObject tLrcObj = lyrRoot.optJSONObject("tlyric");
            String rawLrc = lrcObj != null ? lrcObj.optString("lyric", "").trim() : "";
            String rawTLrc = tLrcObj != null ? tLrcObj.optString("lyric", "").trim() : "";
            if (rawLrc.isEmpty()) return null;

            String merged = mergeLrcAndTranslation(rawLrc, rawTLrc);
            if (Pattern.compile("\\[\\d{1,2}:\\d{2}").matcher(merged).find()) {
                return new LyricHit("online-netease", merged, "");
            }
            return new LyricHit("online-netease", "", merged);
        } catch (Throwable ignored) {
            return null;
        }
    }

    /** 纯 JDK 候选打分（供 JVM 单测，避免依赖 Android stub 的 org.json） */
    public static int scoreLrclibCandidate(
        boolean hasSynced, boolean hasPlain, String candTitleRaw, String targetTitleRaw,
        long candDurSec, long targetDurSec
    ) {
        if (!hasSynced && !hasPlain) return Integer.MIN_VALUE;
        int score = hasSynced ? 100 : 20;
        String normTitle = normText(targetTitleRaw);
        String candTitle = normText(candTitleRaw);
        if (!normTitle.isEmpty() && !candTitle.isEmpty()) {
            if (candTitle.equals(normTitle)) score += 40;
            else if (candTitle.contains(normTitle) || normTitle.contains(candTitle)) score += 15;
        }
        if (targetDurSec > 0L && candDurSec > 0L) {
            long diff = Math.abs(candDurSec - targetDurSec);
            if (diff <= 2L) score += 35;
            else if (diff <= 5L) score += 20;
            else if (diff <= 12L) score += 5;
            else if (diff > 30L) score -= 25;
        }
        return score;
    }

    /** 纯静态 LRCLIB 候选打分（供 JVM 单测） */
    public static JSONObject pickBestLrclibCandidate(JSONArray arr, String rawTitle, long durationSec) {
        if (arr == null || arr.length() == 0) return null;
        JSONObject best = null;
        int bestScore = Integer.MIN_VALUE;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject item = arr.optJSONObject(i);
            if (item == null) continue;
            String synced = optTrimmed(item, "syncedLyrics");
            String plain = optTrimmed(item, "plainLyrics");
            if (synced.isEmpty() && plain.isEmpty()) continue;
            int score = scoreLrclibCandidate(
                !synced.isEmpty(),
                !plain.isEmpty(),
                item.optString("trackName", item.optString("name", "")),
                rawTitle,
                Math.round(item.optDouble("duration", 0.0)),
                durationSec
            );
            if (score > bestScore) {
                bestScore = score;
                best = item;
            }
        }
        return best;
    }

    private static long pickBestNeteaseSongId(JSONArray songs, String rawTitle, long durationMs) {
        String normTitle = normText(rawTitle);
        long bestId = -1L;
        int bestScore = Integer.MIN_VALUE;
        for (int i = 0; i < songs.length(); i++) {
            JSONObject s = songs.optJSONObject(i);
            if (s == null) continue;
            long id = s.optLong("id", -1L);
            if (id <= 0L) continue;
            long candDur = s.optLong("duration", 0L);
            if (durationMs > 0L && candDur > 0L && Math.abs(candDur - durationMs) > 25_000L) {
                continue;
            }
            int score = 0;
            String candTitle = normText(s.optString("name", ""));
            if (!normTitle.isEmpty() && !candTitle.isEmpty()) {
                if (candTitle.equals(normTitle)) score += 50;
                else if (candTitle.contains(normTitle) || normTitle.contains(candTitle)) score += 20;
            }
            if (durationMs > 0L && candDur > 0L) {
                long diff = Math.abs(candDur - durationMs);
                if (diff <= 3_000L) score += 35;
                else if (diff <= 12_000L) score += 15;
            }
            if (score > bestScore) {
                bestScore = score;
                bestId = id;
            }
        }
        return bestId;
    }

    /** 将网易云主歌词与译文按同时间戳（±60ms）合并为标准 LRC 行，前端 parseLrc 自动聚合为双语行 */
    public static String mergeLrcAndTranslation(String rawLrc, String rawTLrc) {
        String main = rawLrc != null ? rawLrc.replace("\r\n", "\n").replace('\r', '\n').trim() : "";
        String trans = rawTLrc != null ? rawTLrc.replace("\r\n", "\n").replace('\r', '\n').trim() : "";
        if (main.isEmpty() || trans.isEmpty()) return main;

        Map<Long, String> transMap = new HashMap<>();
        for (String line : trans.split("\n")) {
            Matcher m = LRC_TIME_RE.matcher(line.trim());
            if (!m.matches()) continue;
            long ts = parseTagMs(m.group(1));
            String text = m.group(2).trim();
            if (ts >= 0L && !text.isEmpty() && !text.equals("//")) {
                transMap.put(ts, text);
            }
        }
        if (transMap.isEmpty()) return main;

        StringBuilder out = new StringBuilder(main.length() + trans.length());
        for (String line : main.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            out.append(trimmed).append('\n');
            Matcher m = LRC_TIME_RE.matcher(trimmed);
            if (!m.matches()) continue;
            String tag = m.group(1);
            String body = m.group(2).trim();
            if (body.isEmpty()) continue;
            long ts = parseTagMs(tag);
            String tText = findNearbyTranslation(transMap, ts);
            if (tText != null && !tText.equals(body)) {
                out.append(tag).append(tText).append('\n');
            }
        }
        return out.toString().trim();
    }

    private static String findNearbyTranslation(Map<Long, String> map, long targetMs) {
        if (targetMs < 0L) return null;
        String exact = map.get(targetMs);
        if (exact != null) return exact;
        for (Map.Entry<Long, String> e : map.entrySet()) {
            if (Math.abs(e.getKey() - targetMs) <= 60L) return e.getValue();
        }
        return null;
    }

    private static long parseTagMs(String tag) {
        if (tag == null || tag.length() < 6) return -1L;
        String inner = tag.substring(1, tag.length() - 1);
        int colon = inner.indexOf(':');
        if (colon <= 0) return -1L;
        try {
            long min = Long.parseLong(inner.substring(0, colon));
            String rest = inner.substring(colon + 1);
            int dot = rest.indexOf('.');
            if (dot < 0) dot = rest.indexOf(':');
            long sec;
            long ms = 0L;
            if (dot >= 0) {
                sec = Long.parseLong(rest.substring(0, dot));
                String frac = rest.substring(dot + 1);
                if (frac.length() == 1) ms = Long.parseLong(frac) * 100L;
                else if (frac.length() == 2) ms = Long.parseLong(frac) * 10L;
                else if (frac.length() >= 3) ms = Long.parseLong(frac.substring(0, 3));
            } else {
                sec = Long.parseLong(rest);
            }
            return min * 60_000L + sec * 1_000L + ms;
        } catch (Throwable t) {
            return -1L;
        }
    }

    private static String httpGetHttpsOnly(String urlStr) throws Exception {
        URL url = new URL(urlStr);
        String host = url.getHost();
        if (!"https".equalsIgnoreCase(url.getProtocol())) return null;
        if (!"lrclib.net".equalsIgnoreCase(host) && !"music.163.com".equalsIgnoreCase(host)) {
            return null;
        }
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(TIMEOUT_MS);
        conn.setReadTimeout(TIMEOUT_MS);
        conn.setInstanceFollowRedirects(false);
        conn.setRequestMethod("GET");
        conn.setRequestProperty("User-Agent", USER_AGENT);
        conn.setRequestProperty("Accept", "application/json");
        try {
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) return null;
            try (InputStream in = conn.getInputStream()) {
                byte[] bytes = AudioEmbeddedLyricsReader.readBoundedBytes(in, MAX_RESPONSE_BYTES);
                return new String(bytes, StandardCharsets.UTF_8).trim();
            }
        } finally {
            conn.disconnect();
        }
    }

    private JSObject readCacheFile(File f) {
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] bytes = AudioEmbeddedLyricsReader.readBoundedBytes(fis, MAX_RESPONSE_BYTES);
            JSONObject o = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            String synced = optTrimmed(o, "syncedLyrics");
            String plain = optTrimmed(o, "plainLyrics");
            String src = optTrimmed(o, "source");
            if (synced.isEmpty() && plain.isEmpty()) return null;
            return new LyricHit(src.isEmpty() ? "online-lrclib" : src, synced, plain).toJSObject(true);
        } catch (Throwable t) {
            return null;
        }
    }

    private void writeCacheFile(File f, LyricHit hit) {
        JSONObject o = new JSONObject();
        try {
            o.put("source", hit.source);
            o.put("syncedLyrics", hit.syncedLyrics);
            o.put("plainLyrics", hit.plainLyrics);
            o.put("cachedAt", System.currentTimeMillis());
        } catch (Throwable ignored) {}
        MusicMetadataStore.writeAtomic(f, o.toString());
    }

    private void pruneCacheDir() {
        try {
            File[] files = cacheDir.listFiles();
            if (files == null || files.length <= MAX_CACHE_FILES) return;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            for (int i = 0; i < files.length - MAX_CACHE_FILES; i++) files[i].delete();
        } catch (Throwable ignored) {}
    }

    private static String urlEncode(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8");
    }

    private static String normText(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT).replaceAll("[\\s()（）\\[\\]【】\\-–—·]+", "").trim();
    }

    private static String optTrimmed(JSONObject o, String key) {
        if (o == null || o.isNull(key)) return "";
        String v = o.optString(key, "");
        return "null".equals(v) ? "" : v.trim();
    }

    private static JSObject emptyResult(boolean fromCache) {
        JSObject o = new JSObject();
        o.put("found", false);
        o.put("source", "none");
        o.put("syncedLyrics", "");
        o.put("plainLyrics", "");
        o.put("fromCache", fromCache);
        return o;
    }

    private static final class LyricHit {
        final String source;
        final String syncedLyrics;
        final String plainLyrics;

        LyricHit(String source, String syncedLyrics, String plainLyrics) {
            this.source = source;
            this.syncedLyrics = syncedLyrics != null ? syncedLyrics : "";
            this.plainLyrics = plainLyrics != null ? plainLyrics : "";
        }

        JSObject toJSObject(boolean fromCache) {
            JSObject o = new JSObject();
            o.put("found", true);
            o.put("source", source);
            o.put("syncedLyrics", syncedLyrics);
            o.put("plainLyrics", plainLyrics);
            o.put("fromCache", fromCache);
            return o;
        }
    }
}