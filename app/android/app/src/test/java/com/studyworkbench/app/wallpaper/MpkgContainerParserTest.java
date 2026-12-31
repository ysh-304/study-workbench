package com.studyworkbench.app.wallpaper;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

public class MpkgContainerParserTest {

    private static void writeU32LE(ByteArrayOutputStream out, long v) {
        out.write((int) (v & 0xFF));
        out.write((int) ((v >> 8) & 0xFF));
        out.write((int) ((v >> 16) & 0xFF));
        out.write((int) ((v >> 24) & 0xFF));
    }

    private static byte[] buildPkg(boolean lengthPrefixed, boolean absoluteOffsets, String name, byte[] payload) {
        ByteArrayOutputStream dir = new ByteArrayOutputStream();
        byte[] magic = (lengthPrefixed ? "PKGV0019" : "PKGM0001").getBytes(StandardCharsets.US_ASCII);
        if (lengthPrefixed) {
            writeU32LE(dir, magic.length);
        }
        dir.write(magic, 0, magic.length);
        writeU32LE(dir, 1);

        byte[] pathBytes = name.getBytes(StandardCharsets.UTF_8);
        int headerLen = dir.size() + 4 + pathBytes.length + 8;
        long offset = absoluteOffsets ? headerLen : 0;

        writeU32LE(dir, pathBytes.length);
        dir.write(pathBytes, 0, pathBytes.length);
        writeU32LE(dir, offset);
        writeU32LE(dir, payload.length);
        dir.write(payload, 0, payload.length);
        return dir.toByteArray();
    }

    private static File writeTemp(byte[] bytes) throws IOException {
        File f = File.createTempFile("swb_mpkg_test_", ".pkg");
        f.deleteOnExit();
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(bytes);
        }
        return f;
    }

    @Test
    public void readDirectory_parsesPrefixedRelativeAndRawAbsolutePackages() throws IOException {
        byte[] payload = "hello-wallpaper-bytes".getBytes(StandardCharsets.US_ASCII);
        File relFile = writeTemp(buildPkg(true, false, "assets/clip.mp4", payload));
        File absFile = writeTemp(buildPkg(false, true, "preview.gif", payload));
        File badFile = writeTemp("NOT_A_PACKAGE_AT_ALL_12345".getBytes(StandardCharsets.US_ASCII));
        try (FileInputStream fisRel = new FileInputStream(relFile);
             FileInputStream fisAbs = new FileInputStream(absFile);
             FileInputStream fisBad = new FileInputStream(badFile)) {
            List<MpkgContainerParser.PkgEntry> relEntries =
                MpkgContainerParser.readDirectory(fisRel.getChannel(), 0L, 0L, relFile.length());
            assertNotNull(relEntries);
            assertEquals(1, relEntries.size());
            assertEquals("clip.mp4", relEntries.get(0).baseName);
            assertEquals(payload.length, relEntries.get(0).length);
            assertEquals(relFile.length() - payload.length, relEntries.get(0).absOffset);

            List<MpkgContainerParser.PkgEntry> absEntries =
                MpkgContainerParser.readDirectory(fisAbs.getChannel(), 0L, 0L, absFile.length());
            assertNotNull(absEntries);
            assertEquals(1, absEntries.size());
            assertEquals("preview.gif", absEntries.get(0).baseName);
            assertEquals(absFile.length() - payload.length, absEntries.get(0).absOffset);

            assertNull(MpkgContainerParser.readDirectory(fisBad.getChannel(), 0L, 0L, badFile.length()));
        } finally {
            //noinspection ResultOfMethodCallIgnored
            relFile.delete();
            //noinspection ResultOfMethodCallIgnored
            absFile.delete();
            //noinspection ResultOfMethodCallIgnored
            badFile.delete();
        }
    }

    @Test
    public void readDirectory_rejectsOutOfBoundsEntryLength() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] magic = "PKGV0019".getBytes(StandardCharsets.US_ASCII);
        writeU32LE(out, magic.length);
        out.write(magic, 0, magic.length);
        writeU32LE(out, 1);
        byte[] pathBytes = "evil.mp4".getBytes(StandardCharsets.UTF_8);
        writeU32LE(out, pathBytes.length);
        out.write(pathBytes, 0, pathBytes.length);
        writeU32LE(out, 0);
        writeU32LE(out, 99999); // 超出文件总长度
        File f = writeTemp(out.toByteArray());
        try (FileInputStream fis = new FileInputStream(f)) {
            assertNull(MpkgContainerParser.readDirectory(fis.getChannel(), 0L, 0L, f.length()));
        } finally {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    @Test
    public void sniffsTexEmbeddedMediaAndVideoContainerMagic() {
        byte[] mp4Head = new byte[] {
            0x00, 0x00, 0x00, 0x20, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'
        };
        byte[] webmHead = new byte[] { 0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0, 0, 0, 0 };
        byte[] invalidHead = new byte[] { 'H', 'T', 'M', 'L', ' ', 'b', 'a', 'd' };
        assertTrue(MpkgContainerParser.hasValidVideoContainerMagic(mp4Head, mp4Head.length));
        assertTrue(MpkgContainerParser.hasValidVideoContainerMagic(webmHead, webmHead.length));
        assertFalse(MpkgContainerParser.hasValidVideoContainerMagic(invalidHead, invalidHead.length));

        byte[] texVideo = new byte[64];
        System.arraycopy("TEXV0005TEXI0001".getBytes(StandardCharsets.US_ASCII), 0, texVideo, 0, 16);
        System.arraycopy(mp4Head, 0, texVideo, 20, mp4Head.length);
        MpkgContainerParser.EmbeddedHit hitVid = MpkgContainerParser.sniffTexEmbeddedMedia(texVideo, 2048);
        assertNotNull(hitVid);
        assertEquals("video", hitVid.mediaKind);
        assertEquals("video/mp4", hitVid.mimeType);
        assertEquals(20, hitVid.offsetDelta);

        byte[] texPng = new byte[64];
        System.arraycopy("TEXV0005".getBytes(StandardCharsets.US_ASCII), 0, texPng, 0, 8);
        byte[] pngSig = new byte[] { (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0 };
        System.arraycopy(pngSig, 0, texPng, 16, pngSig.length);
        MpkgContainerParser.EmbeddedHit hitPng = MpkgContainerParser.sniffTexEmbeddedMedia(texPng, 1024);
        assertNotNull(hitPng);
        assertEquals("image", hitPng.mediaKind);
        assertEquals("image/png", hitPng.mimeType);

        assertNull(MpkgContainerParser.sniffTexEmbeddedMedia(new byte[32], 32));
    }
}
