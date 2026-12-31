package com.studyworkbench.app.wallpaper;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

public class LocalMediaStreamServerTest {

    private static byte[] makePattern(int size) {
        byte[] data = new byte[size];
        for (int i = 0; i < size; i++) {
            data[i] = (byte) ((i * 31 + 7) & 0xFF);
        }
        return data;
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static File writeTempPattern(byte[] pattern) throws IOException {
        File tmp = File.createTempFile("swb_range_test_", ".bin");
        tmp.deleteOnExit();
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(pattern);
        }
        return tmp;
    }

    @Test
    public void parseRange_coversNormalSuffixAndInvalidCases() {
        long[] r1 = LocalMediaStreamServer.parseRange("bytes=0-63", 1000);
        assertNotNull(r1);
        assertArrayEquals(new long[] { 0L, 63L }, r1);

        long[] r2 = LocalMediaStreamServer.parseRange("bytes=900-", 1000);
        assertNotNull(r2);
        assertArrayEquals(new long[] { 900L, 999L }, r2);

        long[] r3 = LocalMediaStreamServer.parseRange("bytes=-100", 1000);
        assertNotNull(r3);
        assertArrayEquals(new long[] { 900L, 999L }, r3);

        long[] r4 = LocalMediaStreamServer.parseRange("bytes=900-5000", 1000);
        assertNotNull(r4);
        assertArrayEquals(new long[] { 900L, 999L }, r4);

        assertNull(LocalMediaStreamServer.parseRange("bytes=1000-1005", 1000));
        assertNull(LocalMediaStreamServer.parseRange("bytes=200-100", 1000));
        assertNull(LocalMediaStreamServer.parseRange("bytes=-", 1000));
        assertNull(LocalMediaStreamServer.parseRange("items=0-5", 1000));
    }

    @Test
    public void fileRangeStream_zeroOffsetWithSkipAndPreSeekMatchTargetTail() throws IOException {
        byte[] pattern = makePattern(100_000);
        File file = writeTempPattern(pattern);
        try {
            // start=0, 0-offset
            try (InputStream in = LocalMediaStreamServer.openFileRangeStream(file, 0L, 63L, false)) {
                assertEquals(0L, in.skip(0L));
                assertArrayEquals(Arrays.copyOfRange(pattern, 0, 64), readAll(in));
            }

            // start > 0 (模拟 MP4 尾部 moov), 0-offset + 单次 O(1) skip(90000)
            try (InputStream in = LocalMediaStreamServer.openFileRangeStream(file, 90_000L, 99_999L, false)) {
                assertEquals(90_000L, in.skip(90_000L));
                assertArrayEquals(Arrays.copyOfRange(pattern, 90_000, 100_000), readAll(in));
            }

            // pre-seek 模式兼容旧内核
            try (InputStream in = LocalMediaStreamServer.openFileRangeStream(file, 90_000L, 99_999L, true)) {
                assertArrayEquals(Arrays.copyOfRange(pattern, 90_000, 100_000), readAll(in));
            }
        } finally {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @Test
    public void channelRangeStream_handlesSliceBaseOffsetSkipAndClose() throws IOException {
        byte[] pattern = makePattern(100_000);
        File file = writeTempPattern(pattern);
        final int baseOffset = 4096;
        try {
            // 0-offset + 单次 O(1) FileChannel.position skip
            AtomicBoolean extraClosed = new AtomicBoolean(false);
            Closeable extra = () -> extraClosed.set(true);
            try (InputStream in = LocalMediaStreamServer.openChannelRangeStream(
                new FileInputStream(file), extra, baseOffset, 50_000L, 50_255L, false
            )) {
                assertEquals(50_000L, in.skip(50_000L));
                byte[] actual = readAll(in);
                assertArrayEquals(
                    Arrays.copyOfRange(pattern, baseOffset + 50_000, baseOffset + 50_256),
                    actual
                );
            }
            assertTrue(extraClosed.get());

            // pre-seek 模式 + extraCloseable 释放
            AtomicBoolean extraClosed2 = new AtomicBoolean(false);
            Closeable extra2 = () -> extraClosed2.set(true);
            try (InputStream in = LocalMediaStreamServer.openChannelRangeStream(
                new FileInputStream(file), extra2, baseOffset, 50_000L, 50_255L, true
            )) {
                byte[] actual = readAll(in);
                assertArrayEquals(
                    Arrays.copyOfRange(pattern, baseOffset + 50_000, baseOffset + 50_256),
                    actual
                );
            }
            assertTrue(extraClosed2.get());
        } finally {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @Test
    public void skipFullyCounted_handlesTinyChunkSkipsAndEof() throws IOException {
        final byte[] data = makePattern(500);
        InputStream trickle = new InputStream() {
            private int pos = 0;

            @Override
            public int read() {
                return pos < data.length ? (data[pos++] & 0xFF) : -1;
            }

            @Override
            public long skip(long n) {
                long can = Math.min(Math.min(n, 7L), data.length - pos);
                pos += (int) can;
                return can;
            }
        };

        assertEquals(250L, LocalMediaStreamServer.skipFullyCounted(trickle, 250L));
        assertEquals(data[250] & 0xFF, trickle.read());
        assertEquals(249L, LocalMediaStreamServer.skipFullyCounted(trickle, 999L));
        assertEquals(-1, trickle.read());
    }

    @Test
    public void selftestRangeStream_distinguishesAutoSkipAndNoAutoSkip() throws IOException {
        try (InputStream in = LocalMediaStreamServer.openSelftestRangeStream(4L, 7L, false)) {
            assertEquals(4L, in.skip(4L));
            assertEquals("4567", new String(readAll(in), StandardCharsets.US_ASCII));
        }

        try (InputStream in = LocalMediaStreamServer.openSelftestRangeStream(4L, 7L, false)) {
            byte[] buf = new byte[4];
            assertEquals(4, in.read(buf));
            assertEquals("0123", new String(buf, StandardCharsets.US_ASCII));
        }

        try (InputStream in = LocalMediaStreamServer.openSelftestRangeStream(4L, 7L, true)) {
            assertEquals("4567", new String(readAll(in), StandardCharsets.US_ASCII));
        }
    }
}
