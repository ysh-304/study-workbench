package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 纯 Android Framework 实现的 Wallpaper Engine .mpkg / .pkg 零复制切片解析器。
 * - 扫描仅读取头部目录表与最多 4 KB 的 .tex 魔数区，绝不解压或复制整包大文件；
 * - 输出精准的 sliceOffset / sliceLength 供 LocalMediaStreamServer 执行 HTTP 206 流式切片播放；
 * - 与前端 core/mpkgParser.ts 完全同构（含 1 层嵌套 scene.pkg、TEXB0004 内嵌 MP4、TEXB0003 内嵌图与 preview.gif）。
 */
public final class MpkgContainerParser {
    private static final int MAX_ENTRIES = 4096;
    private static final int MAX_DIR_BYTES = 4 * 1024 * 1024;
    private static final int MAX_PROJECT_JSON_BYTES = 64 * 1024;
    private static final int MAX_TEX_PROBE_BYTES = 4096;
    private static final int MAX_TEX_CANDIDATES = 8;

    private MpkgContainerParser() {}

    public static final class ParsedMpkg {
        public final WallpaperFolderScanner.ScannedEntry entry;
        public final boolean skippedScene;

        private ParsedMpkg(WallpaperFolderScanner.ScannedEntry entry, boolean skippedScene) {
            this.entry = entry;
            this.skippedScene = skippedScene;
        }
    }

    private static final class PkgEntry {
        final String baseName;
        final String lowerName;
        final long absOffset;
        final long length;

        PkgEntry(String path, long absOffset, long length) {
            int idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
            this.baseName = idx >= 0 ? path.substring(idx + 1) : path;
            this.lowerName = this.baseName.toLowerCase(Locale.US);
            this.absOffset = absOffset;
            this.length = length;
        }
    }

    private static final class RawEntry {
        final String path;
        final long rawOffset;
        final long length;

        RawEntry(String path, long rawOffset, long length) {
            this.path = path;
            this.rawOffset = rawOffset;
            this.length = length;
        }
    }

    private static final class EmbeddedHit {
        final long offsetDelta;
        final long sliceLength;
        final String mediaKind; // "video" | "image"
        final String originTag; // "mpkg-video" | "mpkg-gif" | "mpkg-image"
        final String mimeType;

        EmbeddedHit(long offsetDelta, long sliceLength, String mediaKind, String originTag, String mimeType) {
            this.offsetDelta = offsetDelta;
            this.sliceLength = sliceLength;
            this.mediaKind = mediaKind;
            this.originTag = originTag;
            this.mimeType = mimeType;
        }
    }

    public static ParsedMpkg parseMpkg(
        Context ctx,
        String folderId,
        Uri mpkgUri,
        String fileName,
        long knownSize
    ) {
        try (AssetFileDescriptor afd = ctx.getContentResolver().openAssetFileDescriptor(mpkgUri, "r")) {
            if (afd == null) return new ParsedMpkg(null, false);
            long fileTotal = afd.getLength();
            if (fileTotal < 0) {
                ParcelFileDescriptor pfd = afd.getParcelFileDescriptor();
                if (pfd != null) fileTotal = pfd.getStatSize();
            }
            if (fileTotal < 0) fileTotal = knownSize;
            if (fileTotal < 16) return new ParsedMpkg(null, false);

            long afdBase = Math.max(0L, afd.getStartOffset());
            try (FileInputStream fis = afd.createInputStream()) {
                FileChannel ch = fis.getChannel();
                List<PkgEntry> outerEntries = readDirectory(ch, afdBase, 0L, fileTotal);
                if (outerEntries == null || outerEntries.isEmpty()) {
                    return new ParsedMpkg(null, true);
                }

                String title = stripExtension(fileName);
                String targetFile = "";
                String previewFile = "";
                PkgEntry projectEntry = findByExactName(outerEntries, "project.json");
                if (projectEntry != null && projectEntry.length > 0 && projectEntry.length <= MAX_PROJECT_JSON_BYTES) {
                    byte[] jsonBytes = readExactAt(ch, afdBase + projectEntry.absOffset, (int) projectEntry.length);
                    if (jsonBytes != null) {
                        try {
                            JSONObject meta = new JSONObject(new String(jsonBytes, StandardCharsets.UTF_8));
                            String t = meta.optString("title", "").trim();
                            if (!t.isEmpty()) title = t;
                            targetFile = meta.optString("file", "").trim();
                            previewFile = meta.optString("preview", "").trim();
                        } catch (Exception ignored) {
                            // 损坏 JSON 不阻断后续媒体提取
                        }
                    }
                }

                List<PkgEntry> allEntries = new ArrayList<>(outerEntries);
                for (PkgEntry e : outerEntries) {
                    if ("scene.pkg".equals(e.lowerName) || (e.lowerName.endsWith(".pkg") && e.length > 32)) {
                        List<PkgEntry> inner = readDirectory(ch, afdBase, e.absOffset, e.length);
                        if (inner != null) allEntries.addAll(inner);
                        break;
                    }
                }

                PkgEntry previewEntry = findByName(outerEntries, previewFile);
                if (previewEntry == null || !"image".equals(WallpaperFolderScanner.classifyMediaKind(previewEntry.baseName, ""))) {
                    previewEntry = findDefaultPreview(outerEntries);
                }
                Uri thumbUri = previewEntry != null ? mpkgUri : null;
                long thumbOff = previewEntry != null ? previewEntry.absOffset : 0L;
                long thumbLen = previewEntry != null ? previewEntry.length : -1L;

                // P1: 直接视频条目
                PkgEntry directVideo = findByName(allEntries, targetFile);
                if (directVideo == null || !"video".equals(WallpaperFolderScanner.classifyMediaKind(directVideo.baseName, ""))) {
                    directVideo = pickLargestByKind(allEntries, "video", false);
                }
                if (directVideo != null && directVideo.length >= 256) {
                    byte[] magicHead = readExactAt(ch, afdBase + directVideo.absOffset, 16);
                    if (hasValidVideoContainerMagic(magicHead, magicHead != null ? magicHead.length : 0)) {
                        String id = WallpaperFolderScanner.stableHash(folderId + "|" + mpkgUri + "|" + directVideo.absOffset, 20);
                        String mime = WallpaperFolderScanner.resolveMimeType(directVideo.baseName, "", "video");
                        return new ParsedMpkg(
                            new WallpaperFolderScanner.ScannedEntry(
                                id, folderId, title, "video", "mpkg-video",
                                mpkgUri, thumbUri, mime, directVideo.length,
                                directVideo.absOffset, directVideo.length, thumbOff, thumbLen
                            ),
                            false
                        );
                    }
                }

                // P2: .tex 内嵌 MP4 视频（按体积降序最多探测前 8 个）
                List<PkgEntry> texList = new ArrayList<>();
                for (PkgEntry e : allEntries) {
                    if (e.lowerName.endsWith(".tex") && e.length >= 64) texList.add(e);
                }
                texList.sort(Comparator.comparingLong((PkgEntry e) -> e.length).reversed());
                int texLimit = Math.min(MAX_TEX_CANDIDATES, texList.size());

                PkgEntry firstImgTex = null;
                EmbeddedHit firstImgHit = null;
                for (int i = 0; i < texLimit; i++) {
                    PkgEntry tex = texList.get(i);
                    int probeLen = (int) Math.min(MAX_TEX_PROBE_BYTES, tex.length);
                    byte[] probe = readExactAt(ch, afdBase + tex.absOffset, probeLen);
                    if (probe == null) continue;
                    EmbeddedHit hit = sniffTexEmbeddedMedia(probe, tex.length);
                    if (hit == null) continue;
                    if ("video".equals(hit.mediaKind)) {
                        long absOff = tex.absOffset + hit.offsetDelta;
                        String id = WallpaperFolderScanner.stableHash(folderId + "|" + mpkgUri + "|" + absOff, 20);
                        return new ParsedMpkg(
                            new WallpaperFolderScanner.ScannedEntry(
                                id, folderId, title, "video", "mpkg-video",
                                mpkgUri, thumbUri, hit.mimeType, hit.sliceLength,
                                absOff, hit.sliceLength, thumbOff, thumbLen
                            ),
                            false
                        );
                    }
                    if (firstImgTex == null) {
                        firstImgTex = tex;
                        firstImgHit = hit;
                    }
                }

                // P3a: 直接非封面 GIF / 图片（GIF 动图优先）
                PkgEntry directImg = pickBestNonPreviewImage(allEntries);
                if (directImg != null && directImg.length > 0) {
                    boolean isGif = directImg.lowerName.endsWith(".gif");
                    String origin = isGif ? "mpkg-gif" : "mpkg-image";
                    String mime = WallpaperFolderScanner.resolveMimeType(directImg.baseName, "", "image");
                    Uri imgThumbUri = mpkgUri;
                    long imgThumbOff = previewEntry != null ? thumbOff : directImg.absOffset;
                    long imgThumbLen = previewEntry != null ? thumbLen : directImg.length;
                    String id = WallpaperFolderScanner.stableHash(folderId + "|" + mpkgUri + "|" + directImg.absOffset, 20);
                    return new ParsedMpkg(
                        new WallpaperFolderScanner.ScannedEntry(
                            id, folderId, title, "image", origin,
                            mpkgUri, imgThumbUri, mime, directImg.length,
                            directImg.absOffset, directImg.length, imgThumbOff, imgThumbLen
                        ),
                        false
                    );
                }

                // P3b: .tex 内嵌 PNG/JPEG/GIF/WebP
                if (firstImgTex != null && firstImgHit != null) {
                    long absOff = firstImgTex.absOffset + firstImgHit.offsetDelta;
                    long imgThumbOff = previewEntry != null ? thumbOff : absOff;
                    long imgThumbLen = previewEntry != null ? thumbLen : firstImgHit.sliceLength;
                    String id = WallpaperFolderScanner.stableHash(folderId + "|" + mpkgUri + "|" + absOff, 20);
                    return new ParsedMpkg(
                        new WallpaperFolderScanner.ScannedEntry(
                            id, folderId, title, "image", firstImgHit.originTag,
                            mpkgUri, mpkgUri, firstImgHit.mimeType, firstImgHit.sliceLength,
                            absOff, firstImgHit.sliceLength, imgThumbOff, imgThumbLen
                        ),
                        false
                    );
                }

                // P4: preview.gif 动态预览图兜底
                PkgEntry previewGif = findByExactName(outerEntries, "preview.gif");
                if (previewGif != null && previewGif.length > 0) {
                    String id = WallpaperFolderScanner.stableHash(folderId + "|" + mpkgUri + "|" + previewGif.absOffset, 20);
                    return new ParsedMpkg(
                        new WallpaperFolderScanner.ScannedEntry(
                            id, folderId, title, "image", "mpkg-gif",
                            mpkgUri, mpkgUri, "image/gif", previewGif.length,
                            previewGif.absOffset, previewGif.length, previewGif.absOffset, previewGif.length
                        ),
                        false
                    );
                }

                return new ParsedMpkg(null, true);
            }
        } catch (Throwable ignored) {
            return new ParsedMpkg(null, true);
        }
    }

    /** 校验常见视频容器文件头魔数，防止损坏切片或假视频文件进入解复用/转码管线 */
    public static boolean hasValidVideoContainerMagic(byte[] head, int count) {
        if (head == null || count < 8) return false;
        int b0 = head[0] & 0xff;
        int b1 = head[1] & 0xff;
        int b2 = head[2] & 0xff;
        int b3 = head[3] & 0xff;
        // MP4 / MOV / M4V / 3GP ISOBMFF box
        if (head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p') return true;
        if (head[4] == 'm' && head[5] == 'o' && head[6] == 'o' && head[7] == 'v') return true;
        if (head[4] == 'm' && head[5] == 'd' && head[6] == 'a' && head[7] == 't') return true;
        if (head[4] == 'w' && head[5] == 'i' && head[6] == 'd' && head[7] == 'e') return true;
        if (head[4] == 'f' && head[5] == 'r' && head[6] == 'e' && head[7] == 'e') return true;
        // MKV / WebM (EBML)
        if (b0 == 0x1a && b1 == 0x45 && b2 == 0xdf && b3 == 0xa3) return true;
        // AVI (RIFF....AVI )
        if (count >= 12 && b0 == 'R' && b1 == 'I' && b2 == 'F' && b3 == 'F'
            && head[8] == 'A' && head[9] == 'V' && head[10] == 'I' && head[11] == ' ') return true;
        // Ogg / OGV
        if (b0 == 'O' && b1 == 'g' && b2 == 'g' && b3 == 'S') return true;
        // FLV
        if (b0 == 'F' && b1 == 'L' && b2 == 'V') return true;
        // ASF / WMV
        if (b0 == 0x30 && b1 == 0x26 && b2 == 0xb2 && b3 == 0x75) return true;
        // MPEG-TS sync byte
        if (b0 == 0x47) return true;
        return false;
    }

    private static List<PkgEntry> readDirectory(FileChannel ch, long afdBase, long baseOffset, long totalSize) {
        if (totalSize < 16) return null;
        byte[] head = readExactAt(ch, afdBase + baseOffset, (int) Math.min(64L, totalSize));
        if (head == null || head.length < 16) return null;

        int entryCountOffset = -1;
        long maybeMagicLen = readU32LE(head, 0);
        if (maybeMagicLen >= 4 && maybeMagicLen <= 32 && head.length >= 4 + maybeMagicLen + 4) {
            String magic = new String(head, 4, (int) maybeMagicLen, StandardCharsets.US_ASCII).toUpperCase(Locale.US);
            if (magic.startsWith("PKG") || magic.startsWith("MPK")) {
                entryCountOffset = 4 + (int) maybeMagicLen;
            }
        }
        if (entryCountOffset < 0) {
            String rawMagic = new String(head, 0, 8, StandardCharsets.US_ASCII).toUpperCase(Locale.US);
            if (rawMagic.startsWith("PKGV") || rawMagic.startsWith("PKGM") || rawMagic.startsWith("MPKG")) {
                entryCountOffset = 8;
            }
        }
        if (entryCountOffset < 0 || entryCountOffset + 4 > head.length) return null;

        long entryCount = readU32LE(head, entryCountOffset);
        if (entryCount <= 0 || entryCount > MAX_ENTRIES) return null;

        long dirStart = entryCountOffset + 4;
        int initialLen = (int) Math.min(256L * 1024L, totalSize - dirStart);
        byte[] buf = readExactAt(ch, afdBase + baseOffset + dirStart, initialLen);
        if (buf == null) return null;

        int cursor = 0;
        List<RawEntry> rawEntries = new ArrayList<>((int) Math.min(entryCount, 64));
        for (long i = 0; i < entryCount; i++) {
            if (cursor + 4 > buf.length) {
                buf = growDirBuffer(ch, afdBase + baseOffset + dirStart, totalSize - dirStart, buf.length, cursor + 4);
                if (buf == null || cursor + 4 > buf.length) return null;
            }
            long pathLen = readU32LE(buf, cursor);
            cursor += 4;
            if (pathLen <= 0 || pathLen > 1024) return null;
            int need = (int) pathLen + 8;
            if (cursor + need > buf.length) {
                buf = growDirBuffer(ch, afdBase + baseOffset + dirStart, totalSize - dirStart, buf.length, cursor + need);
                if (buf == null || cursor + need > buf.length) return null;
            }
            String path = new String(buf, cursor, (int) pathLen, StandardCharsets.UTF_8);
            cursor += (int) pathLen;
            long rawOffset = readU32LE(buf, cursor);
            long length = readU32LE(buf, cursor + 4);
            cursor += 8;
            rawEntries.add(new RawEntry(path, rawOffset, length));
        }

        long dataStart = dirStart + cursor;
        boolean hasZero = false;
        boolean allRelFit = true;
        boolean allAbsFit = true;
        for (RawEntry e : rawEntries) {
            if (e.rawOffset == 0) hasZero = true;
            if (dataStart + e.rawOffset + e.length > totalSize) allRelFit = false;
            if (e.rawOffset < dataStart || e.rawOffset + e.length > totalSize) allAbsFit = false;
        }

        long offsetBase;
        if ((hasZero && allRelFit) || (allRelFit && !allAbsFit)) {
            offsetBase = baseOffset + dataStart;
        } else if (allAbsFit) {
            offsetBase = baseOffset;
        } else {
            return null;
        }

        List<PkgEntry> entries = new ArrayList<>(rawEntries.size());
        for (RawEntry e : rawEntries) {
            long absOffset = offsetBase + e.rawOffset;
            if (absOffset < baseOffset || absOffset + e.length > baseOffset + totalSize) {
                return null;
            }
            entries.add(new PkgEntry(e.path, absOffset, e.length));
        }
        return entries;
    }

    private static byte[] growDirBuffer(
        FileChannel ch,
        long pos,
        long maxAvailable,
        int currentLen,
        int neededLen
    ) {
        if (neededLen > MAX_DIR_BYTES || neededLen > maxAvailable) return null;
        long next = Math.min(maxAvailable, Math.max((long) currentLen * 2L, (long) neededLen + 4096L));
        if (next > MAX_DIR_BYTES) next = Math.min(maxAvailable, MAX_DIR_BYTES);
        if (next < neededLen) return null;
        return readExactAt(ch, pos, (int) next);
    }

    private static EmbeddedHit sniffTexEmbeddedMedia(byte[] probe, long entryLen) {
        if (probe.length < 16) return null;
        String magic = new String(probe, 0, 4, StandardCharsets.US_ASCII);
        if (!"TEXV".equals(magic)) return null;

        // 1) MP4 ftyp 盒
        for (int p = 4; p + 8 <= probe.length; p++) {
            if (probe[p] == 'f' && probe[p + 1] == 't' && probe[p + 2] == 'y' && probe[p + 3] == 'p') {
                long boxSize = readU32BE(probe, p - 4);
                boolean printableBrand = true;
                for (int k = 4; k < 8; k++) {
                    int c = probe[p + k] & 0xff;
                    if (c < 0x20 || c > 0x7e) {
                        printableBrand = false;
                        break;
                    }
                }
                if (boxSize >= 12 && boxSize <= 128 && printableBrand) {
                    int start = p - 4;
                    long len = refineDeclaredLength(probe, start, entryLen);
                    if (len >= 256) {
                        return new EmbeddedHit(start, len, "video", "mpkg-video", "video/mp4");
                    }
                }
            }
        }

        // 2) PNG / JPEG / GIF / WebP
        for (int p = 8; p + 12 <= probe.length; p++) {
            int b0 = probe[p] & 0xff;
            int b1 = probe[p + 1] & 0xff;
            int b2 = probe[p + 2] & 0xff;
            int b3 = probe[p + 3] & 0xff;
            if (b0 == 0x89 && b1 == 0x50 && b2 == 0x4e && b3 == 0x47
                && (probe[p + 4] & 0xff) == 0x0d && (probe[p + 5] & 0xff) == 0x0a
                && (probe[p + 6] & 0xff) == 0x1a && (probe[p + 7] & 0xff) == 0x0a) {
                return new EmbeddedHit(p, refineDeclaredLength(probe, p, entryLen), "image", "mpkg-image", "image/png");
            }
            if (b0 == 0xff && b1 == 0xd8 && b2 == 0xff
                && (b3 == 0xe0 || b3 == 0xe1 || b3 == 0xe2 || b3 == 0xdb || b3 == 0xee)) {
                return new EmbeddedHit(p, refineDeclaredLength(probe, p, entryLen), "image", "mpkg-image", "image/jpeg");
            }
            if (b0 == 'G' && b1 == 'I' && b2 == 'F' && b3 == '8'
                && (probe[p + 4] == '7' || probe[p + 4] == '9') && probe[p + 5] == 'a') {
                return new EmbeddedHit(p, refineDeclaredLength(probe, p, entryLen), "image", "mpkg-gif", "image/gif");
            }
            if (b0 == 'R' && b1 == 'I' && b2 == 'F' && b3 == 'F'
                && probe[p + 8] == 'W' && probe[p + 9] == 'E' && probe[p + 10] == 'B' && probe[p + 11] == 'P') {
                return new EmbeddedHit(p, refineDeclaredLength(probe, p, entryLen), "image", "mpkg-image", "image/webp");
            }
        }
        return null;
    }

    private static long refineDeclaredLength(byte[] probe, int start, long entryLen) {
        if (start >= 4) {
            long declared = readU32LE(probe, start - 4);
            if (declared >= 64 && start + declared <= entryLen) {
                return declared;
            }
        }
        return entryLen - start;
    }

    private static byte[] readExactAt(FileChannel ch, long pos, int length) {
        if (length <= 0 || pos < 0) return null;
        try {
            ch.position(pos);
            ByteBuffer bb = ByteBuffer.allocate(length);
            while (bb.hasRemaining()) {
                int n = ch.read(bb);
                if (n < 0) break;
            }
            if (bb.position() == 0) return null;
            if (bb.position() == length) return bb.array();
            byte[] partial = new byte[bb.position()];
            System.arraycopy(bb.array(), 0, partial, 0, partial.length);
            return partial;
        } catch (IOException e) {
            return null;
        }
    }

    private static long readU32LE(byte[] b, int off) {
        return ((long) b[off] & 0xffL)
            | (((long) b[off + 1] & 0xffL) << 8)
            | (((long) b[off + 2] & 0xffL) << 16)
            | (((long) b[off + 3] & 0xffL) << 24);
    }

    private static long readU32BE(byte[] b, int off) {
        return (((long) b[off] & 0xffL) << 24)
            | (((long) b[off + 1] & 0xffL) << 16)
            | (((long) b[off + 2] & 0xffL) << 8)
            | ((long) b[off + 3] & 0xffL);
    }

    private static PkgEntry findByExactName(List<PkgEntry> entries, String lowerTarget) {
        for (PkgEntry e : entries) {
            if (e.lowerName.equals(lowerTarget)) return e;
        }
        return null;
    }

    private static PkgEntry findByName(List<PkgEntry> entries, String target) {
        if (target == null || target.trim().isEmpty()) return null;
        String clean = target.trim();
        int idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
        if (idx >= 0) clean = clean.substring(idx + 1);
        return findByExactName(entries, clean.toLowerCase(Locale.US));
    }

    private static PkgEntry findDefaultPreview(List<PkgEntry> entries) {
        String[] candidates = { "preview.jpg", "preview.jpeg", "preview.png", "preview.webp", "preview.gif" };
        for (String name : candidates) {
            PkgEntry hit = findByExactName(entries, name);
            if (hit != null) return hit;
        }
        return null;
    }

    private static PkgEntry pickLargestByKind(List<PkgEntry> entries, String kind, boolean excludePreview) {
        PkgEntry best = null;
        for (PkgEntry e : entries) {
            if (excludePreview && e.lowerName.startsWith("preview.")) continue;
            if (kind.equals(WallpaperFolderScanner.classifyMediaKind(e.baseName, ""))) {
                if (best == null || e.length > best.length) best = e;
            }
        }
        return best;
    }

    private static PkgEntry pickBestNonPreviewImage(List<PkgEntry> entries) {
        PkgEntry bestGif = null;
        PkgEntry bestImg = null;
        for (PkgEntry e : entries) {
            if (e.lowerName.startsWith("preview.")) continue;
            if (!"image".equals(WallpaperFolderScanner.classifyMediaKind(e.baseName, ""))) continue;
            if (e.lowerName.endsWith(".gif")) {
                if (bestGif == null || e.length > bestGif.length) bestGif = e;
            } else {
                if (bestImg == null || e.length > bestImg.length) bestImg = e;
            }
        }
        return bestGif != null ? bestGif : bestImg;
    }

    private static String stripExtension(String name) {
        if (name == null || name.isEmpty()) return "MPKG 壁纸";
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        return base.trim().isEmpty() ? "MPKG 壁纸" : base.trim();
    }

    static InputStream openBoundedStream(FileInputStream fis, long maxBytes) {
        return new InputStream() {
            private long remaining = maxBytes;

            @Override
            public int read() throws IOException {
                if (remaining <= 0) return -1;
                int b = fis.read();
                if (b >= 0) remaining--;
                return b;
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                if (remaining <= 0) return -1;
                int toRead = (int) Math.min(len, remaining);
                int n = fis.read(b, off, toRead);
                if (n > 0) remaining -= n;
                return n;
            }
        };
    }
}
