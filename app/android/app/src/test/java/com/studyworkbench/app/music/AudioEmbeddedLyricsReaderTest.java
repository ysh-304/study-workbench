package com.studyworkbench.app.music;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class AudioEmbeddedLyricsReaderTest {
    @Test
    public void decodeLyricsBytes_supportsUtf8BomUtf16AndGb18030() {
        String sample = "[00:01.00]窗外的雨声";
        byte[] utf8Bom = concat(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF}, sample.getBytes(StandardCharsets.UTF_8));
        assertEquals(sample, AudioEmbeddedLyricsReader.decodeLyricsBytes(utf8Bom));

        byte[] utf16Le = concat(new byte[]{(byte) 0xFF, (byte) 0xFE}, sample.getBytes(StandardCharsets.UTF_16LE));
        assertEquals(sample, AudioEmbeddedLyricsReader.decodeLyricsBytes(utf16Le));

        byte[] gb = sample.getBytes(Charset.forName("GB18030"));
        assertEquals(sample, AudioEmbeddedLyricsReader.decodeLyricsBytes(gb));
        assertEquals("", AudioEmbeddedLyricsReader.decodeLyricsBytes(new byte[0]));
    }

    @Test
    public void extractEmbeddedLyrics_readsId3v2UsltUtf8AndUtf16() throws Exception {
        String lyric = "[00:05.00]你好世界";
        byte[] bodyUtf8 = new ByteArrayOutputStream() {{
            write(3); // UTF-8
            write('z'); write('h'); write('o');
            write(0); // empty descriptor
            write(lyric.getBytes(StandardCharsets.UTF_8));
        }}.toByteArray();
        byte[] mp3Utf8 = buildId3v23("USLT", bodyUtf8);
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(mp3Utf8));
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(new ByteArrayInputStream(mp3Utf8), 64 * 1024));

        byte[] bodyUtf16 = new ByteArrayOutputStream() {{
            write(1); // UTF-16 with BOM
            write('e'); write('n'); write('g');
            write(0); write(0); // empty UTF-16 descriptor
            write(0xFF); write(0xFE);
            write(lyric.getBytes(StandardCharsets.UTF_16LE));
        }}.toByteArray();
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(buildId3v23("USLT", bodyUtf16)));
    }

    @Test
    public void extractEmbeddedLyrics_readsFlacVorbisAndMp4Ilst() throws Exception {
        String lyric = "[00:10.00]Night study";
        byte[] flac = buildFlacWithComment("LYRICS=" + lyric);
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(flac));

        byte[] mp4 = buildMp4WithLyr(lyric);
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(mp4));
        assertEquals(lyric, AudioEmbeddedLyricsReader.extractEmbeddedLyrics(new ByteArrayInputStream(mp4), 64 * 1024));
    }

    @Test
    public void extractEmbeddedLyrics_handlesTruncatedOrUnknownDataSafely() {
        assertEquals("", AudioEmbeddedLyricsReader.extractEmbeddedLyrics(new byte[]{1, 2, 3}));
        assertEquals("", AudioEmbeddedLyricsReader.extractEmbeddedLyrics(new byte[]{'I', 'D', '3', 3, 0, 0, 0, 0, 0, 50}));
        assertTrue(AudioEmbeddedLyricsReader.extractEmbeddedLyrics(new byte[]{'f', 'L', 'a', 'C', (byte) 0x84, 0, 0, 10}).isEmpty());
    }

    private static byte[] buildId3v23(String frameId, byte[] body) throws Exception {
        int totalFrame = 10 + body.length;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[]{'I', 'D', '3', 3, 0, 0});
        out.write(encodeSynchsafe(totalFrame));
        out.write(frameId.getBytes(StandardCharsets.ISO_8859_1));
        out.write(u32BE(body.length));
        out.write(new byte[]{0, 0});
        out.write(body);
        return out.toByteArray();
    }

    private static byte[] buildFlacWithComment(String comment) throws Exception {
        byte[] vendor = "test".getBytes(StandardCharsets.UTF_8);
        byte[] comm = comment.getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream block = new ByteArrayOutputStream();
        block.write(u32LE(vendor.length));
        block.write(vendor);
        block.write(u32LE(1));
        block.write(u32LE(comm.length));
        block.write(comm);
        byte[] body = block.toByteArray();

        ByteArrayOutputStream flac = new ByteArrayOutputStream();
        flac.write(new byte[]{'f', 'L', 'a', 'C'});
        flac.write(0x84); // isLast + VORBIS_COMMENT(4)
        flac.write((body.length >>> 16) & 0xFF);
        flac.write((body.length >>> 8) & 0xFF);
        flac.write(body.length & 0xFF);
        flac.write(body);
        return flac.toByteArray();
    }

    private static byte[] buildMp4WithLyr(String lyric) throws Exception {
        byte[] txt = lyric.getBytes(StandardCharsets.UTF_8);
        byte[] dataPayload = concat(new byte[]{0, 0, 0, 1, 0, 0, 0, 0}, txt);
        byte[] dataAtom = box("data", dataPayload);
        byte[] lyrAtom = box(new byte[]{(byte) 0xA9, 'l', 'y', 'r'}, dataAtom);
        byte[] ilstAtom = box("ilst", lyrAtom);
        byte[] metaAtom = box("meta", concat(new byte[]{0, 0, 0, 0}, ilstAtom));
        byte[] udtaAtom = box("udta", metaAtom);
        byte[] moovAtom = box("moov", udtaAtom);
        byte[] ftypAtom = box("ftyp", new byte[]{'M', '4', 'A', ' ', 0, 0, 0, 0});
        return concat(ftypAtom, moovAtom);
    }

    private static byte[] box(String type, byte[] payload) {
        return box(type.getBytes(StandardCharsets.ISO_8859_1), payload);
    }

    private static byte[] box(byte[] type, byte[] payload) {
        int size = 8 + payload.length;
        byte[] out = new byte[size];
        byte[] sz = u32BE(size);
        System.arraycopy(sz, 0, out, 0, 4);
        System.arraycopy(type, 0, out, 4, 4);
        System.arraycopy(payload, 0, out, 8, payload.length);
        return out;
    }

    private static byte[] encodeSynchsafe(int val) {
        return new byte[]{
            (byte) ((val >>> 21) & 0x7F),
            (byte) ((val >>> 14) & 0x7F),
            (byte) ((val >>> 7) & 0x7F),
            (byte) (val & 0x7F)
        };
    }

    private static byte[] u32BE(int v) {
        return new byte[]{(byte) (v >>> 24), (byte) (v >>> 16), (byte) (v >>> 8), (byte) v};
    }

    private static byte[] u32LE(int v) {
        return new byte[]{(byte) v, (byte) (v >>> 8), (byte) (v >>> 16), (byte) (v >>> 24)};
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }
}