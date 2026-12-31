package com.studyworkbench.app.wallpaper;

import android.content.ContentResolver;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.provider.DocumentsContract;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 纯 Android Framework DocumentsContract 实现的公共文件夹壁纸扫描器（零外部 Gradle 依赖）。
 * - 遍历深度最多 3 层，上限 240 条，project.json 读取上限 64 KB；
 * - 支持全常见视频/GIF/图片格式、PC Steam Workshop 目录以及 .mpkg/.pkg 零复制切片解析。
 */
public final class WallpaperFolderScanner {
    public static final int MAX_ITEMS = 240;
    public static final int MAX_DEPTH = 3;
    public static final int MAX_PROJECT_JSON_BYTES = 64 * 1024;
    private static final int MAX_THUMB_DIM = 360;
    private static final int MAX_CACHED_THUMBS = 80;

    private WallpaperFolderScanner() {}

    public static final class ScannedEntry {
        public final String id;
        public final String folderId;
        public final String title;
        public final String mediaKind;   // "video" | "image"
        public final String originTag;   // "mpkg-video"|"mpkg-gif"|"mpkg-image"|"steam-video"|"folder-video"|"folder-gif"|"folder-image"
        public final Uri mediaUri;
        public final Uri thumbUri;       // 可为 null（视频无封面时由本地流服务抽首帧）
        public final String mimeType;
        public final long sizeBytes;
        public final long sliceOffset;
        public final long sliceLength;   // <=0 表示整文件
        public final long thumbSliceOffset;
        public final long thumbSliceLength; // <=0 表示整文件

        public ScannedEntry(
            String id,
            String folderId,
            String title,
            String mediaKind,
            String originTag,
            Uri mediaUri,
            Uri thumbUri,
            String mimeType,
            long sizeBytes
        ) {
            this(id, folderId, title, mediaKind, originTag, mediaUri, thumbUri, mimeType, sizeBytes, 0L, -1L, 0L, -1L);
        }

        public ScannedEntry(
            String id,
            String folderId,
            String title,
            String mediaKind,
            String originTag,
            Uri mediaUri,
            Uri thumbUri,
            String mimeType,
            long sizeBytes,
            long sliceOffset,
            long sliceLength,
            long thumbSliceOffset,
            long thumbSliceLength
        ) {
            this.id = id;
            this.folderId = folderId;
            this.title = title;
            this.mediaKind = mediaKind;
            this.originTag = originTag;
            this.mediaUri = mediaUri;
            this.thumbUri = thumbUri;
            this.mimeType = mimeType;
            this.sizeBytes = sizeBytes;
            this.sliceOffset = Math.max(0L, sliceOffset);
            this.sliceLength = sliceLength;
            this.thumbSliceOffset = Math.max(0L, thumbSliceOffset);
            this.thumbSliceLength = thumbSliceLength;
        }
    }

    public static final class FolderScanResult {
        public final List<ScannedEntry> entries = new ArrayList<>();
        public int skippedSceneCount = 0;
    }

    private static final class DocNode {
        final String docId;
        final String name;
        final String mimeType;
        final long sizeBytes;
        final Uri uri;

        DocNode(String docId, String name, String mimeType, long sizeBytes, Uri uri) {
            this.docId = docId;
            this.name = name != null ? name : "";
            this.mimeType = mimeType != null ? mimeType : "";
            this.sizeBytes = Math.max(0L, sizeBytes);
            this.uri = uri;
        }

        boolean isDirectory() {
            return DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType);
        }
    }

    public static String stableHash(String raw, int len) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.substring(0, Math.min(len, sb.length()));
        } catch (Exception e) {
            return String.format(Locale.US, "%0" + len + "x", raw.hashCode() & 0xffffffffL)
                .substring(0, len);
        }
    }

    public static String resolveFolderDisplayName(Context ctx, Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            String[] cols = new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME };
            try (Cursor cursor = ctx.getContentResolver().query(docUri, cols, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    String name = cursor.getString(0);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // 回退至路径解析
        }
        String last = treeUri.getLastPathSegment();
        if (last != null && !last.isEmpty()) {
            int colon = last.indexOf(':');
            String clean = colon >= 0 ? last.substring(colon + 1) : last;
            int slash = clean.lastIndexOf('/');
            return slash >= 0 ? clean.substring(slash + 1) : clean;
        }
        return "公共壁纸目录";
    }

    public static FolderScanResult scanFolder(
        Context ctx,
        String folderId,
        Uri treeUri,
        int remainingBudget
    ) {
        FolderScanResult result = new FolderScanResult();
        if (remainingBudget <= 0) return result;
        ContentResolver resolver = ctx.getContentResolver();
        String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
        scanDirectoryRecursive(ctx, resolver, treeUri, folderId, rootDocId, "", 1, result, remainingBudget);
        return result;
    }

    private static void scanDirectoryRecursive(
        Context ctx,
        ContentResolver resolver,
        Uri treeUri,
        String folderId,
        String dirDocId,
        String dirName,
        int depth,
        FolderScanResult result,
        int remainingBudget
    ) {
        if (depth > MAX_DEPTH || result.entries.size() >= remainingBudget) return;
        List<DocNode> children = queryChildren(resolver, treeUri, dirDocId);
        if (children.isEmpty()) return;

        DocNode projectJson = null;
        if (depth >= 2) {
            for (DocNode item : children) {
                if (!item.isDirectory() && "project.json".equalsIgnoreCase(item.name)) {
                    projectJson = item;
                    break;
                }
            }
        }

        if (projectJson != null) {
            handleSteamProjectDir(ctx, resolver, folderId, dirName, children, projectJson, result);
            return;
        }

        for (DocNode item : children) {
            if (result.entries.size() >= remainingBudget) break;
            if (item.isDirectory()) {
                if (depth < MAX_DEPTH) {
                    scanDirectoryRecursive(
                        ctx, resolver, treeUri, folderId,
                        item.docId, item.name, depth + 1, result, remainingBudget
                    );
                }
                continue;
            }
            if (isPackageFile(item.name)) {
                MpkgContainerParser.ParsedMpkg parsed =
                    MpkgContainerParser.parseMpkg(ctx, folderId, item.uri, item.name, item.sizeBytes);
                if (parsed.entry != null) {
                    result.entries.add(parsed.entry);
                } else if (parsed.skippedScene) {
                    result.skippedSceneCount++;
                }
                continue;
            }
            ScannedEntry direct = buildDirectEntry(folderId, item, null, false);
            if (direct != null) {
                result.entries.add(direct);
            }
        }
    }

    private static void handleSteamProjectDir(
        Context ctx,
        ContentResolver resolver,
        String folderId,
        String dirName,
        List<DocNode> children,
        DocNode projectJson,
        FolderScanResult result
    ) {
        JSONObject meta = readProjectJson(resolver, projectJson.uri);
        String title = meta != null ? meta.optString("title", "").trim() : "";
        String type = meta != null ? meta.optString("type", "").trim().toLowerCase(Locale.US) : "";
        String targetFile = meta != null ? meta.optString("file", "").trim() : "";
        String previewFile = meta != null ? meta.optString("preview", "").trim() : "";

        DocNode mediaNode = findByNameIgnoreCase(children, targetFile);
        if (mediaNode == null || classifyMediaKind(mediaNode.name, mediaNode.mimeType) == null) {
            mediaNode = pickBestMediaFallback(children);
        }

        if (mediaNode != null) {
            String kind = classifyMediaKind(mediaNode.name, mediaNode.mimeType);
            if (kind != null) {
                DocNode previewNode = findByNameIgnoreCase(children, previewFile);
                if (previewNode == null || !"image".equals(classifyMediaKind(previewNode.name, previewNode.mimeType))) {
                    previewNode = findDefaultPreview(children);
                }
                String displayTitle = !title.isEmpty() ? title : (!dirName.isEmpty() ? dirName : stripExtension(mediaNode.name));
                boolean isGif = isGifNameOrMime(mediaNode.name, mediaNode.mimeType);
                String originTag = "video".equals(kind) ? "steam-video" : (isGif ? "folder-gif" : "folder-image");
                Uri thumbUri = previewNode != null ? previewNode.uri : ("image".equals(kind) ? mediaNode.uri : null);
                String id = stableHash(folderId + "|" + mediaNode.uri.toString(), 20);
                String mime = resolveMimeType(mediaNode.name, mediaNode.mimeType, kind);
                result.entries.add(new ScannedEntry(
                    id, folderId, displayTitle, kind, originTag,
                    mediaNode.uri, thumbUri, mime, mediaNode.sizeBytes
                ));
                return;
            }
        }

        // 若 Steam 子目录内打包了 .mpkg / .pkg，尝试零复制解析
        for (DocNode item : children) {
            if (!item.isDirectory() && isPackageFile(item.name)) {
                MpkgContainerParser.ParsedMpkg parsed =
                    MpkgContainerParser.parseMpkg(ctx, folderId, item.uri, !title.isEmpty() ? title : item.name, item.sizeBytes);
                if (parsed.entry != null) {
                    result.entries.add(parsed.entry);
                    return;
                }
            }
        }

        if ("scene".equals(type) || "web".equals(type)) {
            result.skippedSceneCount++;
        }
    }

    private static ScannedEntry buildDirectEntry(
        String folderId,
        DocNode node,
        Uri overrideThumb,
        boolean markSteam
    ) {
        String kind = classifyMediaKind(node.name, node.mimeType);
        if (kind == null) return null;
        boolean isGif = isGifNameOrMime(node.name, node.mimeType);
        String originTag = "video".equals(kind)
            ? (markSteam ? "steam-video" : "folder-video")
            : (isGif ? "folder-gif" : "folder-image");
        String id = stableHash(folderId + "|" + node.uri.toString(), 20);
        String mime = resolveMimeType(node.name, node.mimeType, kind);
        Uri thumbUri = overrideThumb != null ? overrideThumb : ("image".equals(kind) ? node.uri : null);
        return new ScannedEntry(
            id,
            folderId,
            stripExtension(node.name),
            kind,
            originTag,
            node.uri,
            thumbUri,
            mime,
            node.sizeBytes
        );
    }

    private static List<DocNode> queryChildren(ContentResolver resolver, Uri treeUri, String parentDocId) {
        List<DocNode> out = new ArrayList<>();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
        };
        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return out;
            int idxId = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int idxName = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            int idxMime = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
            int idxSize = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);
            while (cursor.moveToNext()) {
                String docId = idxId >= 0 ? cursor.getString(idxId) : null;
                if (docId == null || docId.isEmpty()) continue;
                String name = idxName >= 0 ? cursor.getString(idxName) : "";
                String mime = idxMime >= 0 ? cursor.getString(idxMime) : "";
                long size = (idxSize >= 0 && !cursor.isNull(idxSize)) ? cursor.getLong(idxSize) : 0L;
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                out.add(new DocNode(docId, name, mime, size, docUri));
            }
        } catch (Exception ignored) {
            // 单个不可读目录静默跳过，避免中断全量扫描
        }
        return out;
    }

    private static JSONObject readProjectJson(ContentResolver resolver, Uri uri) {
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_PROJECT_JSON_BYTES) {
                    return null;
                }
                bos.write(buf, 0, n);
            }
            String text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            return new JSONObject(text);
        } catch (Exception e) {
            return null;
        }
    }

    private static DocNode findByNameIgnoreCase(List<DocNode> nodes, String targetName) {
        if (targetName == null || targetName.trim().isEmpty()) return null;
        String needle = targetName.trim().toLowerCase(Locale.US);
        int slash = Math.max(needle.lastIndexOf('/'), needle.lastIndexOf('\\'));
        if (slash >= 0) needle = needle.substring(slash + 1);
        for (DocNode n : nodes) {
            if (!n.isDirectory() && n.name.toLowerCase(Locale.US).equals(needle)) {
                return n;
            }
        }
        return null;
    }

    private static DocNode findDefaultPreview(List<DocNode> nodes) {
        String[] candidates = { "preview.jpg", "preview.jpeg", "preview.png", "preview.webp", "preview.gif" };
        for (String name : candidates) {
            DocNode hit = findByNameIgnoreCase(nodes, name);
            if (hit != null) return hit;
        }
        return null;
    }

    private static DocNode pickBestMediaFallback(List<DocNode> nodes) {
        DocNode bestVideo = null;
        for (DocNode n : nodes) {
            if (n.isDirectory()) continue;
            String kind = classifyMediaKind(n.name, n.mimeType);
            if ("video".equals(kind)) {
                if (bestVideo == null || n.sizeBytes > bestVideo.sizeBytes) {
                    bestVideo = n;
                }
            }
        }
        return bestVideo;
    }

    static boolean isPackageFile(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.US);
        return lower.endsWith(".mpkg") || lower.endsWith(".pkg");
    }

    static boolean isGifNameOrMime(String name, String mimeType) {
        String lowerName = name != null ? name.toLowerCase(Locale.US) : "";
        String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.US) : "";
        return lowerName.endsWith(".gif") || "image/gif".equals(lowerMime);
    }

    static String classifyMediaKind(String name, String mimeType) {
        String lowerName = name != null ? name.toLowerCase(Locale.US) : "";
        String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.US) : "";
        if (lowerName.endsWith(".mp4") || lowerName.endsWith(".m4v") || lowerName.endsWith(".webm")
            || lowerName.endsWith(".mov") || lowerName.endsWith(".mkv") || lowerName.endsWith(".3gp")
            || lowerName.endsWith(".ogv") || lowerName.endsWith(".ts") || lowerName.endsWith(".avi")) {
            return "video";
        }
        if (lowerName.endsWith(".gif") || lowerName.endsWith(".webp") || lowerName.endsWith(".png")
            || lowerName.endsWith(".apng") || lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
            || lowerName.endsWith(".jfif") || lowerName.endsWith(".bmp") || lowerName.endsWith(".avif")
            || lowerName.endsWith(".heic") || lowerName.endsWith(".heif")) {
            return "image";
        }
        if (lowerMime.startsWith("video/")) return "video";
        if (lowerMime.startsWith("image/")) return "image";
        return null;
    }

    static String resolveMimeType(String name, String rawMime, String kind) {
        String lowerMime = rawMime != null ? rawMime.toLowerCase(Locale.US) : "";
        if (!lowerMime.isEmpty() && !"application/octet-stream".equals(lowerMime)) {
            return lowerMime;
        }
        String lower = name != null ? name.toLowerCase(Locale.US) : "";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".3gp")) return "video/3gpp";
        if (lower.endsWith(".ogv")) return "video/ogg";
        if (lower.endsWith(".avi")) return "video/x-msvideo";
        if (lower.endsWith(".ts")) return "video/mp2t";
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".avif")) return "image/avif";
        if (lower.endsWith(".bmp")) return "image/bmp";
        if (lower.endsWith(".heic")) return "image/heic";
        if (lower.endsWith(".heif")) return "image/heif";
        if (lower.endsWith(".png") || lower.endsWith(".apng")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".jfif")) return "image/jpeg";
        return "video".equals(kind) ? "video/mp4" : "image/jpeg";
    }

    private static String stripExtension(String name) {
        if (name == null || name.isEmpty()) return "自定义壁纸";
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        return base.trim().isEmpty() ? "自定义壁纸" : base.trim();
    }

    public static void deleteThumbnailCache(Context ctx, String id) {
        if (ctx == null || id == null || id.isEmpty()) return;
        File cacheDir = new File(ctx.getCacheDir(), "wp_thumbs");
        File outFile = new File(cacheDir, id + ".jpg");
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
    }

    public static File getOrCreateThumbnail(Context ctx, ScannedEntry entry) {
        return getOrCreateThumbnail(ctx, entry, null);
    }

    public static File getOrCreateThumbnail(Context ctx, ScannedEntry entry, File transcodedOverride) {
        File cacheDir = new File(ctx.getCacheDir(), "wp_thumbs");
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            return null;
        }
        File outFile = new File(cacheDir, entry.id + ".jpg");
        boolean hasOverride = transcodedOverride != null && transcodedOverride.exists() && transcodedOverride.length() > 256;
        if (outFile.exists() && outFile.length() > 0) {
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
            if (bmp == null && entry.thumbUri != null && entry.thumbSliceLength > 0) {
                bmp = decodeScaledSliceBitmap(ctx, entry.thumbUri, entry.thumbSliceOffset, entry.thumbSliceLength, MAX_THUMB_DIM);
            } else if (bmp == null && entry.thumbUri != null) {
                bmp = decodeScaledBitmap(ctx.getContentResolver(), entry.thumbUri, MAX_THUMB_DIM);
            }
            if (bmp == null && "video".equals(entry.mediaKind)) {
                bmp = extractVideoFrame(ctx, entry, MAX_THUMB_DIM);
            }
            if (bmp == null) return null;

            File tmpFile = new File(cacheDir, entry.id + ".jpg.tmp");
            try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 80, fos);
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
        } catch (Throwable e) {
            return null;
        } finally {
            if (bmp != null && !bmp.isRecycled()) {
                bmp.recycle();
            }
        }
    }

    public static File getOrCreateVideoThumbnailFromFile(Context ctx, String id, File videoFile) {
        if (ctx == null || id == null || videoFile == null || !videoFile.exists() || videoFile.length() < 256) {
            return null;
        }
        File cacheDir = new File(ctx.getCacheDir(), "wp_thumbs");
        if (!cacheDir.exists() && !cacheDir.mkdirs()) return null;
        File outFile = new File(cacheDir, id + ".jpg");
        if (outFile.exists() && outFile.length() > 0 && outFile.lastModified() >= videoFile.lastModified()) {
            return outFile;
        }
        Bitmap bmp = null;
        try {
            bmp = extractVideoFrameFromFile(videoFile, MAX_THUMB_DIM);
            if (bmp == null) return null;
            File tmpFile = new File(cacheDir, id + ".jpg.tmp");
            try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 80, fos);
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
        } catch (Throwable e) {
            return null;
        } finally {
            if (bmp != null && !bmp.isRecycled()) bmp.recycle();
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

            int sample = 1;
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            while (longest / sample > maxDim * 2) {
                sample *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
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
                BitmapFactory.decodeStream(MpkgContainerParser.openBoundedStream(fis, length), null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            int sample = 1;
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            while (longest / sample > maxDim * 2) sample *= 2;

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            Bitmap decoded;
            try (AssetFileDescriptor afd2 = ctx.getContentResolver().openAssetFileDescriptor(uri, "r")) {
                if (afd2 == null) return null;
                long base2 = Math.max(0L, afd2.getStartOffset()) + Math.max(0L, offset);
                try (FileInputStream fis2 = afd2.createInputStream()) {
                    fis2.getChannel().position(base2);
                    decoded = BitmapFactory.decodeStream(MpkgContainerParser.openBoundedStream(fis2, length), null, opts);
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

    private static Bitmap extractVideoFrame(Context ctx, ScannedEntry entry, int maxDim) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            if (entry.sliceLength > 0) {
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
