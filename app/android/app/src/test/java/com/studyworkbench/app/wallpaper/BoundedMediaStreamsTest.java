package com.studyworkbench.app.wallpaper;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;

public class BoundedMediaStreamsTest {

    private static byte[] makeData(int size) {
        byte[] data = new byte[size];
        for (int i = 0; i < size; i++) {
            data[i] = (byte) ((i * 17 + 5) & 0xFF);
        }
        return data;
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while ((n = in.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static File writeTemp(byte[] data) throws IOException {
        File tmp = File.createTempFile("swb_bounded_test_", ".bin");
        tmp.deleteOnExit();
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
        }
        return tmp;
    }

    @Test
    public void randomAccessStream_truncatesAtUpperBoundAndClosesIdempotently() throws IOException {
        byte[] data = makeData(60_000);
        File file = writeTemp(data);
        try {
            BoundedMediaStreams.BoundedRandomAccessInputStream in =
                new BoundedMediaStreams.BoundedRandomAccessInputStream(file, 0L, 40_000L);
            assertEquals(39_900L, in.skip(39_900L));
            // 超过 remaining 应被截断为 100
            assertEquals(100L, in.skip(5_000L));
            assertEquals(-1, in.read());
            in.close();
            in.close();
            assertEquals(0L, in.skip(10L));
            assertEquals(-1, in.read());

            try (InputStream range = BoundedMediaStreams.openFileRangeStream(file, 45_000L, 45_199L, false)) {
                assertEquals(45_000L, range.skip(45_000L));
                assertArrayEquals(Arrays.copyOfRange(data, 45_000, 45_200), readAll(range));
            }
        } finally {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @Test
    public void channelStream_respectsSliceBaseOffsetAndClosesExtraOnce() throws IOException {
        byte[] data = makeData(70_000);
        File file = writeTemp(data);
        try {
            AtomicInteger closeCount = new AtomicInteger(0);
            Closeable extra = closeCount::incrementAndGet;
            InputStream in = BoundedMediaStreams.openChannelRangeStream(
                new FileInputStream(file), extra, 2048L, 30_000L, 30_511L, false
            );
            assertEquals(30_000L, in.skip(30_000L));
            byte[] slice = readAll(in);
            assertArrayEquals(Arrays.copyOfRange(data, 32_048, 32_560), slice);
            in.close();
            in.close();
            assertEquals(1, closeCount.get());
            assertTrue(in.read() == -1);
        } finally {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }
}
