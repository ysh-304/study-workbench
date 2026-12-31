package com.studyworkbench.app.wallpaper;

import android.content.ContentResolver;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Comparator;

/**
 * 壁纸缩略图解码、缩放、抽帧与 LRU 缓存统一管理（收口自 WallpaperFolderScanner 与 WallpaperBridgePlugin）。
 */
final class WallpaperThumbnailStore {
    static final int MAX_THUMB_DIM = 360;
    private static final int MAX_CACHED_THUMBS = 80;
    private static final String DIR_THUMBS_CACHE = "wp_thumbs";

    private WallpaperThumbnailStore() {}

    static void deleteThumbnailCache(Context ctx, String id) {
        if (ctx == null || id == null || id.isEmpty()) return;
        File cacheDir = new File(ctx.getCacheDir(), DIR_THUMBS_CACHE);
        File outFile = new File(cacheDir, id + ".jpg");
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
    }

    static File getOrCreateFolderThumbnail(
        Context ctx,
        WallpaperFolderScanner.ScannedEntry entry,
        File transcodedOverride
    ) {
        File cacheDir = new File(ctx.getCacheDir(), DIR_THUMBS_CACHE);
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            return null;
        }
        File outFile = new File(cacheDir, entry.id + ".jpg");
        boolean hasOverride = transcodedOverride != null && transcodedOverride.exists() && transcodedOverride.length() > 256L;
        if (outFile.exists() && outFile.length() > 0L) {
            if (!hasOverride || outFile.lastModified() >= transcodedOverride.lastModified()) {
                return outFile;
            }
        }

        Bitmap bmp = null;
        try {
            // 若已有转码缓存文件，优先从干净的标准转码文件抽帧，避免继续抽损坏的原视频
            if (hasOverride) {
                bmp = extractVideoFrameFromFile(transcodedOverride, MAX_THUMB_DIM);
            }
            if (bmp == null && entry.thumbUri != null && entry.thumbSliceLength > 0L) {
                bmp = decodeScaledSliceBitmap(ctx, entry.thumbUri, entry.thumbSliceOffset, entry.thumbSliceLength, MAX_THUMB_DIM);
            } else if (bmp == null && entry.thumbUri != null) {
                bmp = decodeScaledBitmap(ctx.getContentResolver(), entry.thumbUri, MAX_THUMB_DIM);
            }
            if (bmp == null && "video".equals(entry.mediaKind)) {
                bmp = extractVideoFrame(ctx, entry, MAX_THUMB_DIM);
            }
            if (bmp == null) return null;
            return writeCachedJpeg(cacheDir, outFile, entry.id + ".jpg.tmp", bmp, 80);
        } catch (Throwable e) {
            return null;
        } finally {
            if (bmp != null && !bmp.isRecycled()) {
                bmp.recycle();
            }
        }
    }

    static File getOrCreateVideoThumbnailFromFile(Context ctx, String id, File videoFile) {
        if (ctx == null || id == null || videoFile == null || !videoFile.exists() || videoFile.length() < 256L) {
            return null;
        }
        File cacheDir = new File(ctx.getCacheDir(), DIR_THUMBS_CACHE);
        if (!cacheDir.exists() && !cacheDir.mkdirs()) return null;
        File outFile = new File(cacheDir, id + ".jpg");
        if (outFile.exists() && outFile.length() > 0L && outFile.lastModified() >= videoFile.lastModified()) {
            return outFile;
        }
        Bitmap bmp = null;
        try {
            bmp = extractVideoFrameFromFile(videoFile, MAX_THUMB_DIM);
            if (bmp == null) return null;
            return writeCachedJpeg(cacheDir, outFile, id + ".jpg.tmp", bmp, 80);
        } catch (Throwable e) {
            return null;
        } finally {
            if (bmp != null && !bmp.isRecycled()) bmp.recycle();
        }
    }

    static String saveNativeImageThumbIfNeeded(
        NativeWallpaperRepository repo,
        String id,
        File imgFile,
        String mime
    ) {
        if ("image/gif".equalsIgnoreCase(mime)) return "";
        Bitmap bmp = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(imgFile.getAbsolutePath(), bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return "";
            int sample = computeSampleSize(bounds.outWidth, bounds.outHeight, MAX_THUMB_DIM);
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            bmp = BitmapFactory.decodeFile(imgFile.getAbsolutePath(), opts);
            return writeNativeScaledThumb(repo, id, bmp);
        } catch (Throwable e) {
            return "";
        } finally {
            if (bmp != null && !bmp.isRecycled()) bmp.recycle();
        }
    }

    static String saveNativeVideoThumb(
        Context ctx,
        NativeWallpaperRepository repo,
        String id,
        File videoFile,
        Uri previewUri,
        long previewOff,
        long previewLen
    ) {
        if (previewUri != null && previewLen > 0L) {
            try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(previewUri, "r")) {
                if (afd != null) {
                    long base = Math.max(0L, afd.getStartOffset()) + Math.max(0L, previewOff);
                    try (FileInputStream fis = afd.createInputStream()) {
                        fis.getChannel().position(base);
                        Bitmap bmp = BitmapFactory.decodeStream(MediaIoUtils.openBoundedStream(fis, previewLen));
                        String name = writeNativeScaledThumb(repo, id, bmp);
                        if (!name.isEmpty()) return name;
                    }
                }
            } catch (Throwable ignored) {
                // 回退至视频首帧抽取
            }
        }
        Bitmap frame = extractVideoFrameFromFile(videoFile, MAX_THUMB_DIM);
        return writeNativeScaledThumb(repo, id, frame);
    }

    private static File writeCachedJpeg(File cacheDir, File outFile, String tmpName, Bitmap bmp, int quality) {
        File tmpFile = new File(cacheDir, tmpName);
        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
            bmp.compress(Bitmap.CompressFormat.JPEG, quality, fos);
        } catch (Throwable e) {
            NativeWallpaperRepository.deleteQuietly(tmpFile);
            return null;
        }
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
        if (!tmpFile.renameTo(outFile)) {
            //noinspection ResultOfMethodCallIgnored
            tmpFile.delete();
            return null;
        }
        pruneThumbCache(cacheDir);
        return outFile;
    }

    private static String writeNativeScaledThumb(NativeWallpaperRepository repo, String id, Bitmap src) {
        if (src == null) return "";
        Bitmap scaled = null;
        try {
            scaled = scaleDown(src, MAX_THUMB_DIM);
            String thumbName = id + "_thumb.jpg";
            File out = NativeWallpaperRepository.resolveSafeChild(repo.getWallpapersDir(), thumbName);
            File tmp = repo.createTempFile(repo.getWallpapersDir(), id + "_t", ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 82, fos);
            }
            if (out.exists()) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
            }
            if (tmp.renameTo(out)) return thumbName;
            NativeWallpaperRepository.deleteQuietly(tmp);
            return "";
        } catch (Throwable e) {
            return "";
        } finally {
            if (scaled != null && scaled != src && !scaled.isRecycled()) scaled.recycle();
            if (!src.isRecycled()) src.recycle();
        }
    }

    private static Bitmap decodeScaledBitmap(ContentResolver resolver, Uri uri, int maxDim) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                BitmapFactory.decodeStream(is, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = computeSampleSize(bounds.outWidth, bounds.outHeight, maxDim);
            Bitmap decoded;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                decoded = BitmapFactory.decodeStream(is, null, opts);
            }
            return scaleDown(decoded, maxDim);
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap decodeScaledSliceBitmap(
        Context ctx,
        Uri uri,
        long offset,
        long length,
        int maxDim
    ) {
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (afd == null) return null;
            long base = Math.max(0L, afd.getStartOffset()) + Math.max(0L, offset);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (FileInputStream fis = afd.createInputStream()) {
                fis.getChannel().position(base);
                BitmapFactory.decodeStream(MediaIoUtils.openBoundedStream(fis, length), null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = computeSampleSize(bounds.outWidth, bounds.outHeight, maxDim);
            Bitmap decoded;
            try (AssetFileDescriptor afd2 = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
                if (afd2 == null) return null;
                long base2 = Math.max(0L, afd2.getStartOffset()) + Math.max(0L, offset);
                try (FileInputStream fis2 = afd2.createInputStream()) {
                    fis2.getChannel().position(base2);
                    decoded = BitmapFactory.decodeStream(MediaIoUtils.openBoundedStream(fis2, length), null, opts);
                }
            }
            return scaleDown(decoded, maxDim);
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap extractVideoFrameFromFile(File videoFile, int maxDim) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(videoFile.getAbsolutePath());
            return grabBestFrame(retriever, maxDim);
        } catch (Throwable e) {
            return null;
        } finally {
            try {
                retriever.release();
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }

    private static Bitmap extractVideoFrame(Context ctx, WallpaperFolderScanner.ScannedEntry entry, int maxDim) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            if (entry.sliceLength > 0L) {
                try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(entry.mediaUri, "r")) {
                    if (afd == null) return null;
                    retriever.setDataSource(
                        afd.getFileDescriptor(),
                        Math.max(0L, afd.getStartOffset()) + Math.max(0L, entry.sliceOffset),
                        entry.sliceLength
                    );
                    return grabBestFrame(retriever, maxDim);
                }
            }
            retriever.setDataSource(ctx, entry.mediaUri);
            return grabBestFrame(retriever, maxDim);
        } catch (Throwable e) {
            return null;
        } finally {
            try {
                retriever.release();
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }

    private static Bitmap grabBestFrame(MediaMetadataRetriever retriever, int maxDim) {
        Bitmap frame = null;
        try {
            frame = retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
        } catch (Throwable ignored) {}
        if (frame == null) {
            try {
                frame = retriever.getFrameAtTime(500_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            } catch (Throwable ignored) {}
        }
        if (frame == null) {
            try {
                frame = retriever.getFrameAtTime(-1);
            } catch (Throwable ignored) {}
        }
        return scaleDown(frame, maxDim);
    }

    private static int computeSampleSize(int width, int height, int maxDim) {
        int sample = 1;
        int longest = Math.max(width, height);
        while (longest / sample > maxDim * 2) {
            sample *= 2;
        }
        return sample;
    }

    private static Bitmap scaleDown(Bitmap src, int maxDim) {
        if (src == null) return null;
        int w = src.getWidth();
        int h = src.getHeight();
        int longest = Math.max(w, h);
        if (longest <= maxDim) return src;
        float ratio = (float) maxDim / (float) longest;
        int nw = Math.max(1, Math.round(w * ratio));
        int nh = Math.max(1, Math.round(h * ratio));
        Bitmap scaled = Bitmap.createScaledBitmap(src, nw, nh, true);
        if (scaled != src) src.recycle();
        return scaled;
    }

    private static void pruneThumbCache(File dir) {
        File[] files = dir.listFiles((d, name) -> name.endsWith(".jpg"));
        if (files == null || files.length <= MAX_CACHED_THUMBS) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        int removeCount = files.length - MAX_CACHED_THUMBS;
        for (int i = 0; i < removeCount; i++) {
            //noinspection ResultOfMethodCallIgnored
            files[i].delete();
        }
    }
}
