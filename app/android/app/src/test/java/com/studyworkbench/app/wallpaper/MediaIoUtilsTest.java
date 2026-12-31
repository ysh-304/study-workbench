package com.studyworkbench.app.wallpaper;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MediaIoUtilsTest {

    @Test
    public void validatesIdsAndStableHashes() {
        assertTrue(MediaIoUtils.isValidWallpaperId("nw_0123456789abcdef"));
        assertTrue(MediaIoUtils.isValidWallpaperId("0123456789abcdef0123"));
        assertFalse(MediaIoUtils.isValidWallpaperId("short"));
        assertFalse(MediaIoUtils.isValidWallpaperId("../evil_path_1234"));
        assertFalse(MediaIoUtils.isValidWallpaperId("UPPERCASE_123456"));
        assertFalse(MediaIoUtils.isValidWallpaperId(null));

        String h1 = MediaIoUtils.stableHash("folder|uri", 20);
        String h2 = MediaIoUtils.stableHash("folder|uri", 20);
        assertEquals(20, h1.length());
        assertEquals(h1, h2);
        assertTrue(h1.matches("^[0-9a-f]{20}$"));
    }

    @Test
    public void classifiesMediaMimeAndExtensions() {
        assertTrue(MediaIoUtils.isPackageFile("scene.MPKG"));
        assertTrue(MediaIoUtils.isPackageFile("nested.pkg"));
        assertFalse(MediaIoUtils.isPackageFile("video.mp4"));

        assertTrue(MediaIoUtils.isGifNameOrMime("loop.GIF", ""));
        assertTrue(MediaIoUtils.isGifNameOrMime("file", "image/gif"));
        assertFalse(MediaIoUtils.isGifNameOrMime("pic.png", "image/png"));

        assertEquals("video", MediaIoUtils.classifyMediaKind("demo.MKV", ""));
        assertEquals("video", MediaIoUtils.classifyMediaKind("blob", "video/webm"));
        assertEquals("image", MediaIoUtils.classifyMediaKind("wall.heic", ""));
        assertEquals("image", MediaIoUtils.classifyMediaKind("wall", "image/webp"));
        assertNull(MediaIoUtils.classifyMediaKind("notes.txt", "text/plain"));

        assertEquals("video/x-matroska", MediaIoUtils.resolveMimeType("a.mkv", "application/octet-stream", "video"));
        assertEquals("image/jpeg", MediaIoUtils.resolveMimeType("cover.jfif", "", "image"));
        assertEquals("video/mp4", MediaIoUtils.resolveMimeType("a.unknown", "video/mp4", "video"));

        assertEquals("my.wall", MediaIoUtils.stripExtension("my.wall.mp4"));
        assertEquals("MPKG 壁纸", MediaIoUtils.stripExtension("", "MPKG 壁纸"));
        assertEquals(".webm", MediaIoUtils.extensionOf("clip.WEBM"));
        assertEquals(".webm", MediaIoUtils.normalizeSafeVideoExt(".webm"));
        assertEquals(".mp4", MediaIoUtils.normalizeSafeVideoExt("bad.exe"));
        assertEquals(".mkv", MediaIoUtils.guessExtFromMime("video/x-matroska", ".mp4"));
        assertEquals(".png", MediaIoUtils.guessExtFromMime("image/png", ".jpg"));
    }

    @Test
    public void formatsThrowableAndBoundsStreamsSafely() throws IOException {
        assertEquals("磁盘空间不足", MediaIoUtils.safeThrowableMsg(new IOException("磁盘空间不足"), "默认"));
        assertEquals("默认（IllegalStateException）", MediaIoUtils.safeThrowableMsg(new IllegalStateException(""), "默认"));
        assertEquals("默认", MediaIoUtils.safeThrowableMsg(null, "默认"));

        byte[] data = "0123456789ABCDEF".getBytes(StandardCharsets.US_ASCII);
        try (InputStream bounded = MediaIoUtils.openBoundedStream(new ByteArrayInputStream(data), 6)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16];
            int n;
            while ((n = bounded.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            assertArrayEquals("012345".getBytes(StandardCharsets.US_ASCII), bos.toByteArray());
        }

        InputStream trickle = new InputStream() {
            int pos = 0;

            @Override
            public int read() {
                return pos < data.length ? (data[pos++] & 0xFF) : -1;
            }

            @Override
            public long skip(long n) {
                long step = Math.min(Math.min(n, 3L), data.length - pos);
                pos += (int) step;
                return step;
            }
        };
        assertEquals(10L, MediaIoUtils.skipFullyCounted(trickle, 10L));
        assertEquals('A', trickle.read());
    }
}
