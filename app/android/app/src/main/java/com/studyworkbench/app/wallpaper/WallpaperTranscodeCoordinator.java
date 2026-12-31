package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.os.SystemClock;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 统一收口文件夹视频转码、原生视频重转（共享熔断/进度/取消/清理流水线）及前置极速兼容性探测。
 */
final class WallpaperTranscodeCoordinator {
    private final Context appContext;
    private final NativeWallpaperRepository repository;
    private final LocalMediaStreamServer streamServer;
    private final TranscodeCircuitBreaker circuitBreaker;
    private final WallpaperTranscodeClient transcodeClient;
    private final FolderBindingManager folderBindings;
    private final WallpaperImportCoordinator importCoordinator;

    WallpaperTranscodeCoordinator(
        Context context,
        NativeWallpaperRepository repository,
        LocalMediaStreamServer streamServer,
        TranscodeCircuitBreaker circuitBreaker,
        WallpaperTranscodeClient transcodeClient,
        FolderBindingManager folderBindings,
        WallpaperImportCoordinator importCoordinator
    ) {
        this.appContext = context.getApplicationContext();
        this.repository = repository;
        this.streamServer = streamServer;
        this.circuitBreaker = circuitBreaker;
        this.transcodeClient = transcodeClient;
        this.folderBindings = folderBindings;
        this.importCoordinator = importCoordinator;
    }

    /** 返回 null 表示用户主动取消 */
    JSObject transcodeFolderWallpaper(
        String id,
        WallpaperFolderScanner.ScannedEntry entry,
        boolean force,
        String rawFormat,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        String targetFormat = normalizeFormat(rawFormat);
        if (force) {
            repository.deleteTranscodedCacheFiles(id);
            streamServer.clearFolderOverride(id);
            WallpaperThumbnailStore.deleteThumbnailCache(appContext, id);
        } else {
            File existing = repository.getTranscodedCacheFile(id, targetFormat);
            if (existing != null) {
                String mime = NativeWallpaperRepository.mimeForFile(existing);
                streamServer.overrideFolderWithCachedFile(id, existing, mime);
                WallpaperThumbnailStore.getOrCreateFolderThumbnail(appContext, entry, existing);
                long ver = existing.lastModified();
                JSObject ret = new JSObject();
                ret.put("id", id);
                ret.put("mediaUrl", streamServer.buildMediaUrlWithVersion(id, ver));
                ret.put("thumbUrl", streamServer.buildThumbUrlWithVersion(id, ver));
                ret.put("optimized", true);
                ret.put("cached", true);
                ret.put("format", targetFormat);
                ret.put("storageBytes", repository.computeStorageStats().bytes);
                return ret;
            }
        }

        File tmpIn = null;
        File tmpOut = null;
        try {
            long expectedBytes = entry.sliceLength > 0L
                ? entry.sliceLength
                : MediaIoUtils.resolveExpectedSourceBytes(appContext, entry.mediaUri, entry.sizeBytes);
            MediaIoUtils.ensureEnoughDiskSpace(appContext, expectedBytes);

            String ext = MediaIoUtils.guessExtFromMime(entry.mimeType, ".mp4");
            listener.onProgress("probing", 4, "正在分析视频格式与容器头…");
            VideoCompatProbe.ProbeResult probe = VideoCompatProbe.probeUri(
                appContext, entry.mediaUri, entry.sliceOffset, entry.sliceLength, ext
            );

            tmpIn = MediaIoUtils.createTempInputFile(appContext, id, MediaIoUtils.normalizeSafeVideoExt(ext));
            String tmpOutExt = "webm".equals(targetFormat) ? ".tmp.webm" : ".tmp.mp4";
            tmpOut = repository.createTempFile(repository.getTranscodeCacheDir(), id, tmpOutExt);
            cancelFlag.set(false);

            listener.onProgress("extracting", 6, "正在提取源视频…");
            MediaIoUtils.copyUriSliceToFile(
                appContext, entry.mediaUri, entry.sliceOffset, entry.sliceLength, tmpIn, cancelFlag, listener
            );
            if (cancelFlag.get()) {
                listener.onProgress("cancelled", 0, "已取消转码修复");
                return null;
            }
            if (!tmpIn.exists() || tmpIn.length() < 256L || !VideoCompatProbe.hasValidVideoMagic(tmpIn)) {
                String badMsg = "源文件头损坏或切片无效，无法转码";
                circuitBreaker.recordFailureSync(id, entry.title, badMsg);
                throw new IOException(badMsg);
            }

            boolean forceFfmpeg = force || "webm".equals(targetFormat);
            VideoTranscoder.TranscodeResult res = runIsolatedTranscode(
                id, entry.title, tmpIn, tmpOut, probe, forceFfmpeg, targetFormat, cancelFlag, listener
            );
            if (res == null) {
                listener.onProgress("cancelled", 0, "已取消转码修复");
                return null;
            }

            File committed = repository.commitTranscodedCacheFile(id, tmpOut, targetFormat);
            tmpOut = null;
            String mime = NativeWallpaperRepository.mimeForFile(committed);
            streamServer.overrideFolderWithCachedFile(id, committed, mime);
            WallpaperThumbnailStore.deleteThumbnailCache(appContext, id);
            WallpaperThumbnailStore.getOrCreateFolderThumbnail(appContext, entry, committed);
            long ver = System.currentTimeMillis();
            listener.onProgress("done", 100, "已完成转码优化并缓存");

            JSObject ret = new JSObject();
            ret.put("id", id);
            ret.put("mediaUrl", streamServer.buildMediaUrlWithVersion(id, ver));
            ret.put("thumbUrl", streamServer.buildThumbUrlWithVersion(id, ver));
            ret.put("optimized", true);
            ret.put("cached", false);
            ret.put("engine", res.engine);
            ret.put("format", targetFormat);
            ret.put("storageBytes", repository.computeStorageStats().bytes);
            return ret;
        } finally {
            NativeWallpaperRepository.deleteQuietly(tmpIn);
            NativeWallpaperRepository.deleteQuietly(tmpOut);
        }
    }

    /** 返回 null 表示用户主动取消 */
    JSObject retranscodeNativeWallpaper(
        String id,
        NativeWallpaperRepository.NativeWallpaperRecord orig,
        File origFile,
        boolean force,
        String rawFormat,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        String targetFormat = normalizeFormat(rawFormat);
        File tmpIn = null;
        File tmpOut = null;
        try {
            MediaIoUtils.ensureEnoughDiskSpace(appContext, origFile.length());
            listener.onProgress("probing", 4, "正在分析本地视频格式…");
            VideoCompatProbe.ProbeResult probe = VideoCompatProbe.probeFile(origFile, orig.fileName);

            tmpIn = MediaIoUtils.createTempInputFile(appContext, id, MediaIoUtils.normalizeSafeVideoExt(orig.fileName));
            String outExt = "webm".equals(targetFormat) ? ".webm" : ".mp4";
            tmpOut = repository.createTempFile(repository.getWallpapersDir(), id, ".tmp" + outExt);
            cancelFlag.set(false);

            listener.onProgress("extracting", 8, "正在准备源视频副本…");
            MediaIoUtils.copyFileToFile(origFile, tmpIn, cancelFlag);
            if (cancelFlag.get()) {
                listener.onProgress("cancelled", 0, "已取消转码");
                return null;
            }

            boolean forceFfmpeg = force || "webm".equals(targetFormat);
            VideoTranscoder.TranscodeResult res = runIsolatedTranscode(
                id, orig.title, tmpIn, tmpOut, probe, forceFfmpeg, targetFormat, cancelFlag, listener
            );
            if (res == null) {
                listener.onProgress("cancelled", 0, "已取消转码");
                return null;
            }

            String finalFileName = id + outExt;
            File finalFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), finalFileName);
            if (finalFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                finalFile.delete();
            }
            if (!tmpOut.renameTo(finalFile)) {
                throw new IOException("保存重转视频失败");
            }
            tmpOut = null;
            if (!orig.fileName.equals(finalFileName)) {
                NativeWallpaperRepository.deleteQuietly(origFile);
            }

            WallpaperThumbnailStore.deleteThumbnailCache(appContext, id);
            NativeWallpaperRepository.deleteQuietly(repository.getThumbFile(orig));
            String thumbName = WallpaperThumbnailStore.saveNativeVideoThumb(
                appContext, repository, id, finalFile, null, 0L, -1L
            );
            String mime = "webm".equals(targetFormat) ? "video/webm" : "video/mp4";
            NativeWallpaperRepository.NativeWallpaperRecord updated = new NativeWallpaperRepository.NativeWallpaperRecord(
                id, orig.title, "video", orig.originTag, mime, finalFileName, thumbName,
                finalFile.length(), true, orig.createdAt
            );
            repository.saveRecord(updated);

            long ver = System.currentTimeMillis();
            JSObject payload = importCoordinator.buildNativeListPayload();
            JSObject itemJs = importCoordinator.recordToJs(updated);
            itemJs.put("mediaUrl", streamServer.buildMediaUrlWithVersion(id, ver));
            itemJs.put("thumbUrl", streamServer.buildThumbUrlWithVersion(id, ver));
            payload.put("item", itemJs);
            payload.put("engine", res.engine);
            payload.put("format", targetFormat);
            listener.onProgress("done", 100, "已完成强制重转");
            return payload;
        } finally {
            NativeWallpaperRepository.deleteQuietly(tmpIn);
            NativeWallpaperRepository.deleteQuietly(tmpOut);
        }
    }

    /** 文件夹与原生视频共用的独立进程转码执行与熔断流水线；返回 null 表示取消 */
    private VideoTranscoder.TranscodeResult runIsolatedTranscode(
        String id,
        String title,
        File tmpIn,
        File tmpOut,
        VideoCompatProbe.ProbeResult probe,
        boolean forceFfmpeg,
        String targetFormat,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        circuitBreaker.markInFlightSync(id, title);
        try {
            VideoTranscoder.TranscodeResult res = transcodeClient.transcodeFile(
                id, tmpIn, tmpOut, probe, forceFfmpeg, targetFormat, listener
            );
            if (res.cancelled || cancelFlag.get()) {
                NativeWallpaperRepository.deleteQuietly(tmpOut);
                return null;
            }
            if (!res.success) {
                NativeWallpaperRepository.deleteQuietly(tmpOut);
                circuitBreaker.recordFailureSync(id, title, res.errorMessage);
                throw new IOException(res.errorMessage);
            }
            circuitBreaker.clearFailureSync(id);
            return res;
        } finally {
            circuitBreaker.clearInFlightSync();
        }
    }

    JSObject probeWallpaperCompat(String id) {
        long t0 = SystemClock.elapsedRealtime();
        try {
            WallpaperFolderScanner.ScannedEntry entry = folderBindings.getEntry(id);
            if (entry != null) {
                File override = streamServer.getFolderOverrideFile(id);
                File cached = override != null ? override : repository.getTranscodedCacheFile(id);
                if (cached != null) {
                    return buildProbeJson(
                        id, true, true, true, "已存在转码优化缓存",
                        0, 0, 0f, 0L, NativeWallpaperRepository.mimeForFile(cached),
                        SystemClock.elapsedRealtime() - t0
                    );
                }
                if (!"video".equals(entry.mediaKind)) {
                    return buildProbeJson(
                        id, true, true, true, "非视频壁纸",
                        0, 0, 0f, 0L, entry.mimeType != null ? entry.mimeType : "",
                        SystemClock.elapsedRealtime() - t0
                    );
                }
                String probeName = MediaIoUtils.guessExtFromMime(entry.mimeType, ".mp4");
                VideoCompatProbe.ProbeResult res = VideoCompatProbe.probeUriFast(
                    appContext, entry.mediaUri, entry.sliceOffset, entry.sliceLength, probeName, true
                );
                return buildProbeJson(
                    id, true, false, res.compatible, res.reason,
                    res.width, res.height, res.frameRate, res.durationMs, res.videoMime,
                    SystemClock.elapsedRealtime() - t0
                );
            }

            if (id.startsWith("nw_")) {
                NativeWallpaperRepository.NativeWallpaperRecord rec = repository.findRecord(id);
                if (rec != null) {
                    if (!"video".equals(rec.mediaKind)) {
                        return buildProbeJson(
                            id, true, true, true, "非视频壁纸",
                            0, 0, 0f, 0L, rec.mimeType,
                            SystemClock.elapsedRealtime() - t0
                        );
                    }
                    File mediaFile = repository.getMediaFile(rec);
                    if (mediaFile != null && mediaFile.exists() && mediaFile.length() > 0L) {
                        VideoCompatProbe.ProbeResult res =
                            VideoCompatProbe.probeFileFast(mediaFile, rec.fileName, true);
                        return buildProbeJson(
                            id, true, rec.optimized, res.compatible, res.reason,
                            res.width, res.height, res.frameRate, res.durationMs, res.videoMime,
                            SystemClock.elapsedRealtime() - t0
                        );
                    }
                }
            }

            return buildProbeJson(
                id, false, false, true, "未找到壁纸条目，交由播放器直接尝试",
                0, 0, 0f, 0L, "",
                SystemClock.elapsedRealtime() - t0
            );
        } catch (Throwable t) {
            return buildProbeJson(
                id, false, false, true,
                "快检异常已放行：" + MediaIoUtils.safeThrowableMsg(t, "unknown"),
                0, 0, 0f, 0L, "",
                SystemClock.elapsedRealtime() - t0
            );
        }
    }

    static JSObject buildProbeJson(
        String id,
        boolean found,
        boolean optimized,
        boolean compatible,
        String reason,
        int width,
        int height,
        float frameRate,
        long durationMs,
        String videoMime,
        long elapsedMs
    ) {
        JSObject ret = new JSObject();
        ret.put("id", id);
        ret.put("found", found);
        ret.put("optimized", optimized);
        ret.put("compatible", compatible);
        ret.put("reason", reason != null ? reason : "");
        ret.put("width", width);
        ret.put("height", height);
        ret.put("frameRate", frameRate);
        ret.put("durationMs", durationMs);
        ret.put("videoMime", videoMime != null ? videoMime : "");
        ret.put("elapsedMs", Math.max(0L, elapsedMs));
        return ret;
    }

    private static String normalizeFormat(String rawFormat) {
        return "webm".equalsIgnoreCase(rawFormat) ? "webm" : "mp4";
    }
}
