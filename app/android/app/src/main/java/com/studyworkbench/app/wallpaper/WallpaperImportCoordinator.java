package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.IOException;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 原生私有壁纸仓库导入、索引刷新与删除协调器（图片 / GIF / .mpkg / 视频直存或独立进程转码）。
 */
final class WallpaperImportCoordinator {
    private final Context appContext;
    private final NativeWallpaperRepository repository;
    private final LocalMediaStreamServer streamServer;
    private final TranscodeCircuitBreaker circuitBreaker;
    private final WallpaperTranscodeClient transcodeClient;

    WallpaperImportCoordinator(
        Context context,
        NativeWallpaperRepository repository,
        LocalMediaStreamServer streamServer,
        TranscodeCircuitBreaker circuitBreaker,
        WallpaperTranscodeClient transcodeClient
    ) {
        this.appContext = context.getApplicationContext();
        this.repository = repository;
        this.streamServer = streamServer;
        this.circuitBreaker = circuitBreaker;
        this.transcodeClient = transcodeClient;
    }

    void refreshNativeIndexSync() {
        List<NativeWallpaperRepository.NativeWallpaperRecord> records = repository.listRecords();
        streamServer.replaceNativeEntries(records, repository);
    }

    JSObject buildNativeListPayload() {
        List<NativeWallpaperRepository.NativeWallpaperRecord> records = repository.listRecords();
        streamServer.replaceNativeEntries(records, repository);
        JSArray arr = new JSArray();
        for (NativeWallpaperRepository.NativeWallpaperRecord r : records) {
            arr.put(recordToJs(r));
        }
        JSObject ret = new JSObject();
        ret.put("items", arr);
        ret.put("storageBytes", repository.computeStorageStats().bytes);
        return ret;
    }

    JSObject recordToJs(NativeWallpaperRepository.NativeWallpaperRecord r) {
        JSObject obj = new JSObject();
        obj.put("id", r.id);
        obj.put("title", r.title);
        obj.put("mediaKind", r.mediaKind);
        obj.put("originTag", r.originTag);
        obj.put("mimeType", r.mimeType);
        File media = repository.getMediaFile(r);
        long ver = media != null ? media.lastModified() : r.createdAt;
        obj.put("mediaUrl", streamServer.buildMediaUrlWithVersion(r.id, ver));
        boolean hasThumb = repository.getThumbFile(r) != null || "video".equals(r.mediaKind);
        obj.put("thumbUrl", hasThumb ? streamServer.buildThumbUrlWithVersion(r.id, ver) : null);
        obj.put("sizeBytes", r.sizeBytes);
        obj.put("optimized", r.optimized);
        obj.put("createdAt", r.createdAt);
        return obj;
    }

    JSObject deleteNative(String id) {
        repository.deleteRecord(id);
        circuitBreaker.clearFailureSync(id);
        return buildNativeListPayload();
    }

    /** 返回 null 表示用户主动取消 */
    JSObject importFromUri(
        Uri uri,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        String id = repository.newNativeId();
        String[] meta = MediaIoUtils.queryDisplayMeta(appContext, uri);
        String displayName = meta[0];
        String rawMime = meta[1];
        long sizeHint = -1L;
        try {
            if (!meta[2].isEmpty()) sizeHint = Long.parseLong(meta[2]);
        } catch (NumberFormatException ignored) {
            sizeHint = -1L;
        }

        if (MediaIoUtils.isPackageFile(displayName)) {
            listener.onProgress("probing", 4, "正在解析 .mpkg 壁纸包…");
            MpkgContainerParser.ParsedMpkg parsed =
                MpkgContainerParser.parseMpkg(appContext, "native", uri, displayName, sizeHint);
            if (parsed.entry == null) {
                listener.onProgress("error", 0, "纯 3D 场景包无法直接导入");
                throw new IOException("该 .mpkg 是纯 3D 着色器场景包（无内嵌视频或图片），请使用「系统动态壁纸透传（Wallpaper Engine）」运行");
            }
            WallpaperFolderScanner.ScannedEntry e = parsed.entry;
            NativeWallpaperRepository.NativeWallpaperRecord rec;
            if ("video".equals(e.mediaKind)) {
                String videoFileName = MediaIoUtils.guessExtFromMime(e.mimeType, ".mp4");
                rec = importVideoSource(
                    id, e.title, uri, e.sliceOffset, e.sliceLength, videoFileName, e.originTag,
                    e.thumbUri, e.thumbSliceOffset, e.thumbSliceLength, cancelFlag, listener
                );
            } else {
                rec = importImageSource(
                    id, e.title, uri, e.sliceOffset, e.sliceLength, e.mimeType,
                    MediaIoUtils.guessExtFromMime(e.mimeType, ".png"), e.originTag
                );
            }
            return rec == null ? null : finalizeImport(rec);
        }

        String kind = MediaIoUtils.classifyMediaKind(displayName, rawMime);
        if (kind == null) {
            throw new IOException("不支持的文件格式：" + displayName);
        }
        String title = MediaIoUtils.stripExtension(displayName);
        String mime = MediaIoUtils.resolveMimeType(displayName, rawMime, kind);

        NativeWallpaperRepository.NativeWallpaperRecord rec;
        if ("video".equals(kind)) {
            rec = importVideoSource(
                id, title, uri, 0L, -1L, displayName, "local-video",
                null, 0L, -1L, cancelFlag, listener
            );
        } else {
            boolean isGif = MediaIoUtils.isGifNameOrMime(displayName, mime);
            String originTag = isGif ? "local-gif" : "local-image";
            String ext = MediaIoUtils.guessExtFromMime(mime, MediaIoUtils.extensionOf(displayName, ".jpg"));
            rec = importImageSource(id, title, uri, 0L, -1L, mime, ext, originTag);
        }
        return rec == null ? null : finalizeImport(rec);
    }

    private NativeWallpaperRepository.NativeWallpaperRecord importImageSource(
        String id,
        String title,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String mime,
        String ext,
        String originTag
    ) throws IOException {
        String fileName = id + ext;
        File outFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), fileName);
        MediaIoUtils.copyUriSliceToFile(appContext, uri, sliceOffset, sliceLength, outFile, null, null);
        String thumbName = WallpaperThumbnailStore.saveNativeImageThumbIfNeeded(repository, id, outFile, mime);
        NativeWallpaperRepository.NativeWallpaperRecord rec = new NativeWallpaperRepository.NativeWallpaperRecord(
            id, title, "image", originTag, mime, fileName, thumbName,
            outFile.length(), true, System.currentTimeMillis()
        );
        repository.saveRecord(rec);
        return rec;
    }

    private NativeWallpaperRepository.NativeWallpaperRecord importVideoSource(
        String id,
        String title,
        Uri uri,
        long sliceOffset,
        long sliceLength,
        String probeFileName,
        String originTag,
        Uri thumbUri,
        long thumbSliceOffset,
        long thumbSliceLength,
        AtomicBoolean cancelFlag,
        VideoTranscoder.ProgressListener listener
    ) throws IOException {
        listener.onProgress("probing", 4, "正在检测视频编码兼容性…");
        VideoCompatProbe.ProbeResult probe =
            VideoCompatProbe.probeUri(appContext, uri, sliceOffset, sliceLength, probeFileName);

        String finalFileName = id + ".mp4";
        File finalFile = NativeWallpaperRepository.resolveSafeChild(repository.getWallpapersDir(), finalFileName);
        File tmpFile = repository.createTempFile(repository.getWallpapersDir(), id, ".tmp.mp4");

        if (probe.compatible) {
            listener.onProgress("finalizing", 82, "编码已兼容，正在导入私有仓库…");
            try {
                MediaIoUtils.copyUriSliceToFile(appContext, uri, sliceOffset, sliceLength, tmpFile, null, null);
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    throw new IOException("保存视频文件失败");
                }
            } catch (Throwable e) {
                NativeWallpaperRepository.deleteQuietly(tmpFile);
                throw (e instanceof IOException) ? (IOException) e : new IOException(MediaIoUtils.safeThrowableMsg(e, "保存视频失败"), e);
            }
        } else {
            MediaIoUtils.ensureEnoughDiskSpace(appContext, MediaIoUtils.resolveExpectedSourceBytes(appContext, uri, sliceLength));
            String srcExt = MediaIoUtils.normalizeSafeVideoExt(probeFileName);
            File tmpIn = MediaIoUtils.createTempInputFile(appContext, id, srcExt);
            cancelFlag.set(false);
            circuitBreaker.markInFlightSync(id, title);
            try {
                listener.onProgress("extracting", 6, "检测到 " + probe.reason + "，正在提取源视频…");
                MediaIoUtils.copyUriSliceToFile(appContext, uri, sliceOffset, sliceLength, tmpIn, cancelFlag, listener);
                if (cancelFlag.get()) {
                    listener.onProgress("cancelled", 0, "已取消转码");
                    return null;
                }
                if (!tmpIn.exists() || tmpIn.length() < 256L || !VideoCompatProbe.hasValidVideoMagic(tmpIn)) {
                    String badMsg = "源文件头损坏或不是有效视频容器";
                    circuitBreaker.recordFailureSync(id, title, badMsg);
                    throw new IOException(badMsg);
                }

                VideoTranscoder.TranscodeResult res = transcodeClient.transcodeFile(id, tmpIn, tmpFile, probe, listener);
                if (res.cancelled || cancelFlag.get()) {
                    NativeWallpaperRepository.deleteQuietly(tmpFile);
                    listener.onProgress("cancelled", 0, "已取消转码");
                    return null;
                }
                if (!res.success) {
                    NativeWallpaperRepository.deleteQuietly(tmpFile);
                    circuitBreaker.recordFailureSync(id, title, res.errorMessage);
                    throw new IOException(res.errorMessage);
                }
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    NativeWallpaperRepository.deleteQuietly(tmpFile);
                    throw new IOException("转码后保存失败");
                }
                circuitBreaker.clearFailureSync(id);
            } finally {
                circuitBreaker.clearInFlightSync();
                NativeWallpaperRepository.deleteQuietly(tmpIn);
                NativeWallpaperRepository.deleteQuietly(tmpFile);
            }
        }

        String thumbName = WallpaperThumbnailStore.saveNativeVideoThumb(
            appContext, repository, id, finalFile, thumbUri, thumbSliceOffset, thumbSliceLength
        );
        NativeWallpaperRepository.NativeWallpaperRecord rec = new NativeWallpaperRepository.NativeWallpaperRecord(
            id, title, "video", originTag, "video/mp4", finalFileName, thumbName,
            finalFile.length(), true, System.currentTimeMillis()
        );
        repository.saveRecord(rec);
        listener.onProgress("done", 100, "导入完成");
        return rec;
    }

    private JSObject finalizeImport(NativeWallpaperRepository.NativeWallpaperRecord rec) {
        JSObject payload = buildNativeListPayload();
        payload.put("cancelled", false);
        payload.put("item", recordToJs(rec));
        return payload;
    }
}
