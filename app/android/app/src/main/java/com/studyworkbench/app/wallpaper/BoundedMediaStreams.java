package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;

import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.channels.FileChannel;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 同源媒体拦截器专用有界输入流集合：
 * - skip() 优先走 O(1) RandomAccessFile.seek() 或 FileChannel.position()；
 * - 支持 0-offset（Chromium 自动 skip）与 pre-seek 两种 Range 契约；
 * - close() 幂等安全释放底层双句柄。
 */
final class BoundedMediaStreams {
    private BoundedMediaStreams() {}

    static InputStream openFileRangeStream(File file, long start, long end, boolean preSeek) throws IOException {
        long contentLen = end - start + 1L;
        if (preSeek) {
            return new BoundedRandomAccessInputStream(file, start, contentLen);
        }
        return new BoundedRandomAccessInputStream(file, 0L, end + 1L);
    }

    static InputStream openChannelRangeStream(
        FileInputStream fis,
        Closeable extraCloseable,
        long baseOffset,
        long start,
        long end,
        boolean preSeek
    ) throws IOException {
        long contentLen = end - start + 1L;
        if (preSeek) {
            return new BoundedChannelInputStream(fis, extraCloseable, baseOffset, start, contentLen);
        }
        return new BoundedChannelInputStream(fis, extraCloseable, baseOffset, 0L, end + 1L);
    }

    /** 基于 RandomAccessFile 的有界输入流，skip() 走 O(1) seek，close() 安全释放文件句柄 */
    static final class BoundedRandomAccessInputStream extends InputStream {
        private final RandomAccessFile raf;
        private long remaining;
        private final AtomicBoolean closed = new AtomicBoolean(false);

        BoundedRandomAccessInputStream(File file, long start, long length) throws IOException {
            this.raf = new RandomAccessFile(file, "r");
            try {
                if (start > 0L) this.raf.seek(start);
                this.remaining = Math.max(0L, length);
            } catch (IOException e) {
                this.raf.close();
                throw e;
            }
        }

        @Override
        public int read() throws IOException {
            if (closed.get() || remaining <= 0L) return -1;
            int b = raf.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (closed.get() || remaining <= 0L) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = raf.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (closed.get() || n <= 0L || remaining <= 0L) return 0L;
            long fp = raf.getFilePointer();
            long fileLen = raf.length();
            long availInFile = Math.max(0L, fileLen - fp);
            long toSkip = Math.min(Math.min(n, remaining), availInFile);
            if (toSkip <= 0L) return 0L;
            raf.seek(fp + toSkip);
            remaining -= toSkip;
            return toSkip;
        }

        @Override
        public void close() throws IOException {
            if (closed.compareAndSet(false, true)) {
                raf.close();
            }
        }
    }

    /** 基于 FileInputStream/FileChannel 的有界输入流，skip() 优先走 O(1) FileChannel.position() */
    static final class BoundedChannelInputStream extends InputStream {
        private final FileInputStream fis;
        private final Closeable extraCloseable;
        private long remaining; // <0 表示读到 EOF
        private final AtomicBoolean closed = new AtomicBoolean(false);

        BoundedChannelInputStream(
            FileInputStream fis,
            Closeable extraCloseable,
            long baseOffset,
            long relStart,
            long length
        ) throws IOException {
            this.fis = fis;
            this.extraCloseable = extraCloseable;
            long base = Math.max(0L, baseOffset);
            long offset = Math.max(0L, relStart);
            if (offset > 0L) {
                boolean seeked = false;
                try {
                    FileChannel ch = fis.getChannel();
                    if (ch != null) {
                        ch.position(base + offset);
                        seeked = true;
                    }
                } catch (IOException | RuntimeException ignored) {
                    seeked = false;
                }
                if (!seeked) {
                    MediaIoUtils.skipFullyCounted(fis, offset);
                }
            }
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (closed.get() || remaining == 0L) return -1;
            int b = fis.read();
            if (b >= 0 && remaining > 0L) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (closed.get() || remaining == 0L) return -1;
            int toRead = remaining > 0L ? (int) Math.min(len, remaining) : len;
            int n = fis.read(b, off, toRead);
            if (n > 0 && remaining > 0L) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (closed.get() || n <= 0L || remaining == 0L) return 0L;
            long max = remaining > 0L ? Math.min(n, remaining) : n;
            try {
                FileChannel ch = fis.getChannel();
                if (ch != null) {
                    long cur = ch.position();
                    long size = ch.size();
                    if (cur >= 0L && size > 0L) {
                        long availInFile = Math.max(0L, size - cur);
                        long toSkip = Math.min(max, availInFile);
                        if (toSkip <= 0L) return 0L;
                        ch.position(cur + toSkip);
                        if (remaining > 0L) remaining -= toSkip;
                        return toSkip;
                    }
                }
            } catch (IOException | RuntimeException ignored) {
                // 非可寻址流回退至循环 skipFullyCounted
            }
            long skipped = MediaIoUtils.skipFullyCounted(fis, max);
            if (skipped > 0L && remaining > 0L) remaining -= skipped;
            return skipped;
        }

        @Override
        public void close() throws IOException {
            if (closed.compareAndSet(false, true)) {
                try {
                    fis.close();
                } finally {
                    if (extraCloseable != null) {
                        extraCloseable.close();
                    }
                }
            }
        }
    }

    /** 基于 AssetFileDescriptor 的有界输入流，委托 BoundedChannelInputStream 并确保双句柄释放 */
    static final class BoundedAfdInputStream extends InputStream {
        private final BoundedChannelInputStream delegate;

        BoundedAfdInputStream(Context ctx, Uri uri, long relStart, long length) throws IOException {
            AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r");
            if (afd == null) {
                throw new IOException("无法打开 SAF 媒体描述符");
            }
            FileInputStream stream = null;
            try {
                stream = afd.createInputStream();
                long base = Math.max(0L, afd.getStartOffset());
                this.delegate = new BoundedChannelInputStream(stream, afd, base, relStart, length);
            } catch (IOException | RuntimeException e) {
                if (stream != null) {
                    try { stream.close(); } catch (IOException ignored) {}
                }
                try { afd.close(); } catch (IOException ignored) {}
                throw e;
            }
        }

        @Override
        public int read() throws IOException {
            return delegate.read();
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            return delegate.read(b, off, len);
        }

        @Override
        public long skip(long n) throws IOException {
            return delegate.skip(n);
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }
}
