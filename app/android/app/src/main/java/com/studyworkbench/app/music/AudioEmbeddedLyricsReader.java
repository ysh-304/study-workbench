package com.studyworkbench.app.music;

import android.content.Context;
import android.net.Uri;
import com.studyworkbench.app.music.MusicTrackModel.MusicTrack;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * 本地离线歌词读取与内嵌标签解析器（纯 JDK 字节解析，兼容 Android API 23）：
 * 支持：1. UTF-8/UTF-16/GB18030 .lrc 解码；2. MP3 ID3v2 USLT；
 * 3. FLAC VORBIS_COMMENT (LYRICS=/UNSYNCEDLYRICS=)；4. M4A/MP4 ©lyr atom。
 */
public final class AudioEmbeddedLyricsReader {
    public static final int MAX_LYRICS_BYTES = 512 * 1024;
    private static final int MAX_TAG_BYTES = 2 * 1024 * 1024;
    private static final long MAX_MP4_SCAN_BYTES = 16L * 1024L * 1024L;
    private static final String EMB_NONE_MARKER = "__NONE__";

    public static final class ResolvedLyrics {
        public final boolean found;
        public final String source;
        public final String rawLyrics;

        public ResolvedLyrics(boolean found, String source, String rawLyrics) {
            this.found = found;
            this.source = source != null ? source : "none";
            this.rawLyrics = rawLyrics != null ? rawLyrics : "";
        }
    }

    private AudioEmbeddedLyricsReader() {}

    public static String decodeLyricsBytes(byte[] raw) {
        if (raw == null || raw.length == 0) return "";
        if (raw.length >= 3 && (raw[0] & 0xFF) == 0xEF && (raw[1] & 0xFF) == 0xBB && (raw[2] & 0xFF) == 0xBF) {
            return new String(raw, 3, raw.length - 3, StandardCharsets.UTF_8).trim();
        }
        if (raw.length >= 2 && (raw[0] & 0xFF) == 0xFF && (raw[1] & 0xFF) == 0xFE) {
            return new String(raw, 2, raw.length - 2, StandardCharsets.UTF_16LE).trim();
        }
        if (raw.length >= 2 && (raw[0] & 0xFF) == 0xFE && (raw[1] & 0xFF) == 0xFF) {
            return new String(raw, 2, raw.length - 2, StandardCharsets.UTF_16BE).trim();
        }
        try {
            return StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(raw))
                .toString()
                .trim();
        } catch (Throwable ignored) {
            try {
                return new String(raw, Charset.forName("GB18030")).trim();
            } catch (Throwable ignored2) {
                return new String(raw, StandardCharsets.UTF_8).trim();
            }
        }
    }

    public static byte[] readBoundedBytes(InputStream in, int maxBytes) throws Exception {
        int cap = Math.max(1, maxBytes);
        ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.min(cap, 16 * 1024));
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while (total < cap && (n = in.read(buf, 0, Math.min(buf.length, cap - total))) >= 0) {
            if (n == 0) continue;
            bos.write(buf, 0, n);
            total += n;
        }
        return bos.toByteArray();
    }

    public static String extractEmbeddedLyrics(byte[] data) {
        if (data == null || data.length < 8) return "";
        if (data.length >= 10 && data[0] == 'I' && data[1] == 'D' && data[2] == '3') {
            return extractFromId3v2(data);
        }
        if (data[0] == 'f' && data[1] == 'L' && data[2] == 'a' && data[3] == 'C') {
            return extractFromFlac(data);
        }
        if (data[4] == 'f' && data[5] == 't' && data[6] == 'y' && data[7] == 'p') {
            return extractFromMp4Container(data, 0, data.length);
        }
        return "";
    }

    public static String extractEmbeddedLyrics(InputStream in, long maxScanBytes) {
        if (in == null) return "";
        try {
            byte[] head = readBoundedBytes(in, 12);
            if (head.length < 8) return "";
            if (head.length >= 10 && head[0] == 'I' && head[1] == 'D' && head[2] == '3') {
                int tagSize = readSynchsafe(head, 6);
                int toRead = Math.min(tagSize, MAX_TAG_BYTES);
                byte[] rest = readExactBounded(in, toRead);
                byte[] full = concat(head, rest);
                return extractFromId3v2(full);
            }
            if (head[0] == 'f' && head[1] == 'L' && head[2] == 'a' && head[3] == 'C') {
                byte[] rest = readBoundedBytes(in, MAX_TAG_BYTES);
                return extractFromFlac(concat(head, rest));
            }
            if (head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p') {
                return extractFromMp4Stream(head, in, Math.min(maxScanBytes, MAX_MP4_SCAN_BYTES));
            }
        } catch (Throwable ignored) {}
        return "";
    }

    static ResolvedLyrics resolveLocalTrackLyrics(Context ctx, MusicTrack track, File lyricsDir) {
        if (track == null || track.id.isEmpty()) return new ResolvedLyrics(false, "none", "");
        if (!lyricsDir.exists()) lyricsDir.mkdirs();

        // 1. 用户手动绑定的本地歌词
        File manual = new File(lyricsDir, track.id + ".lrc");
        if (manual.exists() && manual.isFile()) {
            String text = readFileUtf8(manual);
            if (!text.isEmpty()) return new ResolvedLyrics(true, "local-lrc", text);
        }

        // 2. 同目录同名 .lrc（SAF）
        if (!track.lrcUri.isEmpty()) {
            try (InputStream in = ctx.getContentResolver().openInputStream(Uri.parse(track.lrcUri))) {
                if (in != null) {
                    String text = decodeLyricsBytes(readBoundedBytes(in, MAX_LYRICS_BYTES));
                    if (!text.isEmpty()) return new ResolvedLyrics(true, "local-lrc", text);
                }
            } catch (Throwable ignored) {}
        }

        // 3. 内嵌歌词缓存 / 提取
        File embCache = new File(lyricsDir, "emb_" + track.id + ".lrc");
        if (embCache.exists() && embCache.isFile()) {
            String cached = readFileUtf8(embCache);
            if (EMB_NONE_MARKER.equals(cached)) return new ResolvedLyrics(false, "none", "");
            if (!cached.isEmpty()) return new ResolvedLyrics(true, "embedded", cached);
        }

        Uri uri = Uri.parse(track.uri);
        String embedded = "";
        try {
            if ("file".equals(uri.getScheme()) && uri.getPath() != null) {
                try (FileInputStream fis = new FileInputStream(uri.getPath())) {
                    embedded = extractEmbeddedLyrics(fis, MAX_MP4_SCAN_BYTES);
                }
            } else {
                try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
                    if (in != null) embedded = extractEmbeddedLyrics(in, MAX_MP4_SCAN_BYTES);
                }
            }
        } catch (Throwable ignored) {}

        MusicMetadataStore.writeAtomic(embCache, embedded.isEmpty() ? EMB_NONE_MARKER : embedded);
        if (!embedded.isEmpty()) return new ResolvedLyrics(true, "embedded", embedded);
        return new ResolvedLyrics(false, "none", "");
    }

    private static String extractFromId3v2(byte[] data) {
        if (data.length < 10) return "";
        int major = data[3] & 0xFF;
        if (major != 3 && major != 4) return "";
        int flags = data[5] & 0xFF;
        int tagSize = readSynchsafe(data, 6);
        int tagEnd = Math.min(data.length, 10 + Math.max(0, tagSize));
        int pos = 10;
        if ((flags & 0x40) != 0 && pos + 4 <= tagEnd) {
            int extSize = major == 4 ? readSynchsafe(data, pos) : readU32BE(data, pos);
            pos += Math.max(0, major == 4 ? extSize : extSize + 4);
        }
        while (pos + 10 <= tagEnd) {
            if (data[pos] == 0) break;
            String frameId = new String(data, pos, 4, StandardCharsets.ISO_8859_1);
            int frameSize = major == 4 ? readSynchsafe(data, pos + 4) : readU32BE(data, pos + 4);
            pos += 10;
            if (frameSize <= 0 || pos + frameSize > tagEnd) break;
            if ("USLT".equals(frameId) && frameSize > 4) {
                int enc = data[pos] & 0xFF;
                int bodyStart = pos + 4; // 跳过 1B encoding + 3B language
                int bodyEnd = pos + frameSize;
                int textStart = skipTerminatedDescriptor(data, bodyStart, bodyEnd, enc);
                if (textStart < bodyEnd) {
                    String text = decodeId3String(data, textStart, bodyEnd - textStart, enc);
                    if (!text.isEmpty()) return text;
                }
            }
            pos += frameSize;
        }
        return "";
    }

    private static int skipTerminatedDescriptor(byte[] data, int start, int end, int enc) {
        if (enc == 1 || enc == 2) {
            for (int i = start; i + 1 < end; i += 2) {
                if (data[i] == 0 && data[i + 1] == 0) return i + 2;
            }
            return end;
        }
        for (int i = start; i < end; i++) {
            if (data[i] == 0) return i + 1;
        }
        return end;
    }

    private static String decodeId3String(byte[] data, int off, int len, int enc) {
        byte[] slice = new byte[len];
        System.arraycopy(data, off, slice, 0, len);
        String text;
        if (enc == 1) {
            if (len >= 2 && (slice[0] & 0xFF) == 0xFE && (slice[1] & 0xFF) == 0xFF) {
                text = new String(slice, 2, len - 2, StandardCharsets.UTF_16BE);
            } else if (len >= 2 && (slice[0] & 0xFF) == 0xFF && (slice[1] & 0xFF) == 0xFE) {
                text = new String(slice, 2, len - 2, StandardCharsets.UTF_16LE);
            } else {
                text = new String(slice, StandardCharsets.UTF_16LE);
            }
        } else if (enc == 2) {
            text = new String(slice, StandardCharsets.UTF_16BE);
        } else if (enc == 3) {
            text = new String(slice, StandardCharsets.UTF_8);
        } else {
            text = decodeLyricsBytes(slice);
        }
        return stripNul(text).trim();
    }

    private static String extractFromFlac(byte[] data) {
        int pos = 4;
        while (pos + 4 <= data.length) {
            int hdr = data[pos] & 0xFF;
            boolean isLast = (hdr & 0x80) != 0;
            int type = hdr & 0x7F;
            int len = ((data[pos + 1] & 0xFF) << 16) | ((data[pos + 2] & 0xFF) << 8) | (data[pos + 3] & 0xFF);
            pos += 4;
            if (len < 0 || pos + len > data.length) break;
            if (type == 4) {
                String res = parseVorbisComment(data, pos, pos + len);
                if (!res.isEmpty()) return res;
            }
            pos += len;
            if (isLast) break;
        }
        return "";
    }

    private static String parseVorbisComment(byte[] data, int start, int end) {
        if (start + 8 > end) return "";
        int vendorLen = readU32LE(data, start);
        if (vendorLen < 0 || start + 4L + vendorLen + 4L > end) return "";
        int p = start + 4 + vendorLen;
        int count = readU32LE(data, p);
        p += 4;
        String fallback = "";
        for (int i = 0; i < count && p + 4 <= end; i++) {
            int len = readU32LE(data, p);
            p += 4;
            if (len < 0 || p + len > end) break;
            String entry = new String(data, p, len, StandardCharsets.UTF_8);
            p += len;
            int eq = entry.indexOf('=');
            if (eq <= 0) continue;
            String key = entry.substring(0, eq).toUpperCase(Locale.ROOT);
            String val = entry.substring(eq + 1).trim();
            if ("LYRICS".equals(key) && !val.isEmpty()) return val;
            if ("UNSYNCEDLYRICS".equals(key) && !val.isEmpty()) fallback = val;
        }
        return fallback;
    }

    private static String extractFromMp4Stream(byte[] head, InputStream in, long maxScanBytes) throws Exception {
        long pos = 0;
        byte[] hdr = new byte[8];
        System.arraycopy(head, 0, hdr, 0, 8);
        int bufferedCarry = head.length - 8;
        byte[] carry = new byte[bufferedCarry];
        if (bufferedCarry > 0) System.arraycopy(head, 8, carry, 0, bufferedCarry);
        int carryOff = 0;

        while (pos < maxScanBytes) {
            long atomSize = readU32BE(hdr, 0) & 0xFFFFFFFFL;
            int headerLen = 8;
            if (atomSize == 1L) {
                byte[] ext = new byte[8];
                if (!fillBytes(ext, carry, carryOff, in)) break;
                carryOff = Math.min(carry.length, carryOff + 8);
                atomSize = readU64BE(ext, 0);
                headerLen = 16;
            }
            long payload = atomSize - headerLen;
            if (payload < 0L || atomSize == 0L) break;

            boolean isMoov = hdr[4] == 'm' && hdr[5] == 'o' && hdr[6] == 'o' && hdr[7] == 'v';
            if (isMoov && payload <= MAX_TAG_BYTES) {
                byte[] moov = new byte[(int) payload];
                int copied = 0;
                while (carryOff < carry.length && copied < moov.length) {
                    moov[copied++] = carry[carryOff++];
                }
                if (copied < moov.length) {
                    byte[] rest = readExactBounded(in, moov.length - copied);
                    System.arraycopy(rest, 0, moov, copied, rest.length);
                    if (copied + rest.length < moov.length) return "";
                }
                return extractFromMp4Moov(moov, 0, moov.length);
            }

            long skipRem = payload;
            while (carryOff < carry.length && skipRem > 0) {
                carryOff++;
                skipRem--;
            }
            skipFullyBounded(in, skipRem);
            pos += atomSize;
            if (pos >= maxScanBytes) break;
            if (!readFullyOrFalse(in, hdr, 0, 8)) break;
        }
        return "";
    }

    private static String extractFromMp4Container(byte[] data, int start, int end) {
        int pos = start;
        while (pos + 8 <= end) {
            long atomSize = readU32BE(data, pos) & 0xFFFFFFFFL;
            if (atomSize < 8 || pos + atomSize > end) break;
            if (isAtomType(data, pos + 4, 'm', 'o', 'o', 'v')) {
                return extractFromMp4Moov(data, pos + 8, (int) (pos + atomSize));
            }
            pos += (int) atomSize;
        }
        return "";
    }

    private static String extractFromMp4Moov(byte[] data, int start, int end) {
        int udta = findChildAtom(data, start, end, 'u', 'd', 't', 'a');
        if (udta < 0) return "";
        int udtaEnd = udta + readU32BE(data, udta);
        int meta = findChildAtom(data, udta + 8, Math.min(end, udtaEnd), 'm', 'e', 't', 'a');
        if (meta < 0) return "";
        int metaEnd = Math.min(end, meta + readU32BE(data, meta));
        int ilst = findChildAtom(data, meta + 12, metaEnd, 'i', 'l', 's', 't'); // meta 含 4B version+flags
        if (ilst < 0) return "";
        int ilstEnd = Math.min(end, ilst + readU32BE(data, ilst));
        int lyr = findChildAtom(data, ilst + 8, ilstEnd, (char) 0xA9, 'l', 'y', 'r');
        if (lyr < 0) return "";
        int lyrEnd = Math.min(end, lyr + readU32BE(data, lyr));
        int dataAtom = findChildAtom(data, lyr + 8, lyrEnd, 'd', 'a', 't', 'a');
        if (dataAtom < 0) return "";
        int dataSize = readU32BE(data, dataAtom);
        if (dataSize <= 16 || dataAtom + dataSize > end) return "";
        return stripNul(new String(data, dataAtom + 16, dataSize - 16, StandardCharsets.UTF_8)).trim();
    }

    private static int findChildAtom(byte[] data, int start, int end, char a, char b, char c, char d) {
        int pos = start;
        while (pos + 8 <= end) {
            int sz = readU32BE(data, pos);
            if (sz < 8 || pos + sz > end) break;
            if (isAtomType(data, pos + 4, a, b, c, d)) return pos;
            pos += sz;
        }
        return -1;
    }

    private static boolean isAtomType(byte[] data, int off, char a, char b, char c, char d) {
        return (data[off] & 0xFF) == (a & 0xFF)
            && (data[off + 1] & 0xFF) == (b & 0xFF)
            && (data[off + 2] & 0xFF) == (c & 0xFF)
            && (data[off + 3] & 0xFF) == (d & 0xFF);
    }

    private static boolean fillBytes(byte[] dst, byte[] carry, int carryOff, InputStream in) throws Exception {
        int copied = 0;
        while (carryOff + copied < carry.length && copied < dst.length) {
            dst[copied] = carry[carryOff + copied];
            copied++;
        }
        return copied == dst.length || readFullyOrFalse(in, dst, copied, dst.length - copied);
    }

    private static boolean readFullyOrFalse(InputStream in, byte[] dst, int off, int len) throws Exception {
        int got = 0;
        while (got < len) {
            int n = in.read(dst, off + got, len - got);
            if (n < 0) return false;
            got += n;
        }
        return true;
    }

    private static void skipFullyBounded(InputStream in, long count) throws Exception {
        long rem = count;
        byte[] trash = new byte[4096];
        while (rem > 0) {
            long skipped = in.skip(rem);
            if (skipped > 0) { rem -= skipped; continue; }
            int n = in.read(trash, 0, (int) Math.min(trash.length, rem));
            if (n < 0) break;
            rem -= n;
        }
    }

    private static byte[] readExactBounded(InputStream in, int len) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.min(len, 16 * 1024));
        byte[] buf = new byte[8192];
        int rem = len;
        while (rem > 0) {
            int n = in.read(buf, 0, Math.min(buf.length, rem));
            if (n < 0) break;
            bos.write(buf, 0, n);
            rem -= n;
        }
        return bos.toByteArray();
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    private static String readFileUtf8(File f) {
        try (FileInputStream fis = new FileInputStream(f)) {
            return decodeLyricsBytes(readBoundedBytes(fis, MAX_LYRICS_BYTES));
        } catch (Throwable t) {
            return "";
        }
    }

    private static String stripNul(String s) {
        return s.replace("\u0000", "");
    }

    private static int readSynchsafe(byte[] d, int off) {
        return ((d[off] & 0x7F) << 21) | ((d[off + 1] & 0x7F) << 14)
            | ((d[off + 2] & 0x7F) << 7) | (d[off + 3] & 0x7F);
    }

    private static int readU32BE(byte[] d, int off) {
        return ((d[off] & 0xFF) << 24) | ((d[off + 1] & 0xFF) << 16)
            | ((d[off + 2] & 0xFF) << 8) | (d[off + 3] & 0xFF);
    }

    private static int readU32LE(byte[] d, int off) {
        return (d[off] & 0xFF) | ((d[off + 1] & 0xFF) << 8)
            | ((d[off + 2] & 0xFF) << 16) | ((d[off + 3] & 0xFF) << 24);
    }

    private static long readU64BE(byte[] d, int off) {
        long high = readU32BE(d, off) & 0xFFFFFFFFL;
        long low = readU32BE(d, off + 4) & 0xFFFFFFFFL;
        return (high << 32) | low;
    }
}