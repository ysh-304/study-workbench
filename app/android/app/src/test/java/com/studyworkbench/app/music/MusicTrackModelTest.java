package com.studyworkbench.app.music;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

public class MusicTrackModelTest {
    @Test
    public void isSupportedAudioFile_filtersAudioAndProtectsWebmVideos() {
        assertTrue(MusicTrackModel.isSupportedAudioFile("lofi.mp3", "audio/mpeg"));
        assertTrue(MusicTrackModel.isSupportedAudioFile("study.FLAC", ""));
        assertTrue(MusicTrackModel.isSupportedAudioFile("rain.m4a", "application/octet-stream"));
        assertTrue(MusicTrackModel.isSupportedAudioFile("clip.webm", "audio/webm"));
        assertFalse(MusicTrackModel.isSupportedAudioFile("wallpaper.webm", "video/webm"));
        assertFalse(MusicTrackModel.isSupportedAudioFile("wallpaper.webm", ""));
        assertFalse(MusicTrackModel.isSupportedAudioFile("movie.mp4", "video/mp4"));
        assertFalse(MusicTrackModel.isSupportedAudioFile("cover.png", "image/png"));
    }

    @Test
    public void parseArtistTitleFromFilename_handlesDashAndPlainNames() {
        String[] withArtist = MusicTrackModel.parseArtistTitleFromFilename("周杰伦 - 晴天.flac");
        assertEquals("周杰伦", withArtist[0]);
        assertEquals("晴天", withArtist[1]);

        String[] plain = MusicTrackModel.parseArtistTitleFromFilename("rainy_study.mp3");
        assertEquals("", plain[0]);
        assertEquals("rainy_study", plain[1]);
    }

    @Test
    public void computeNextIndex_coversOrderSingleAndShuffleModes() {
        assertEquals(2, MusicTrackModel.computeNextIndex(1, 3, MusicTrackModel.MODE_ORDER, 1, false, 0));
        assertEquals(0, MusicTrackModel.computeNextIndex(2, 3, MusicTrackModel.MODE_ORDER, 1, true, 0));
        assertEquals(2, MusicTrackModel.computeNextIndex(0, 3, MusicTrackModel.MODE_ORDER, -1, false, 0));

        assertEquals(1, MusicTrackModel.computeNextIndex(1, 3, MusicTrackModel.MODE_SINGLE, 1, true, 0));
        assertEquals(2, MusicTrackModel.computeNextIndex(1, 3, MusicTrackModel.MODE_SINGLE, 1, false, 0));

        assertEquals(2, MusicTrackModel.computeNextIndex(1, 3, MusicTrackModel.MODE_SHUFFLE, 1, true, 1));
        assertEquals(0, MusicTrackModel.computeNextIndex(1, 3, MusicTrackModel.MODE_SHUFFLE, 1, true, 0));
        assertEquals(0, MusicTrackModel.computeNextIndex(0, 1, MusicTrackModel.MODE_SHUFFLE, 1, true, 5));
        assertEquals(-1, MusicTrackModel.computeNextIndex(0, 0, MusicTrackModel.MODE_ORDER, 1, true, 0));
    }

    @Test
    public void clampsVolumePositionAndRoundTripsJson() {
        assertEquals(0f, MusicTrackModel.clampVolume(-0.5f), 0.0001f);
        assertEquals(1f, MusicTrackModel.clampVolume(1.8f), 0.0001f);
        assertEquals(0.8f, MusicTrackModel.clampVolume(Float.NaN), 0.0001f);

        assertEquals(0L, MusicTrackModel.clampPosition(-500L, 12000L));
        assertEquals(12000L, MusicTrackModel.clampPosition(99999L, 12000L));
        assertEquals(MusicTrackModel.MODE_ORDER, MusicTrackModel.normalizePlayMode("invalid"));
        assertEquals(MusicTrackModel.MODE_SINGLE, MusicTrackModel.normalizePlayMode("single"));
        assertEquals(MusicTrackModel.MODE_SHUFFLE, MusicTrackModel.normalizePlayMode("shuffle"));
        assertEquals(12, MusicTrackModel.stableHash("study-workbench-music", 12).length());

        MusicTrackModel.MusicTrack t = new MusicTrackModel.MusicTrack(
            "t1", "夜曲", "Artist", "Album", 180000L,
            "file:///tmp/a.mp3", "imported", "", "data:image/jpeg;base64,abc", "t1.jpg", 2048L
        );
        assertEquals("t1", t.id);
        assertEquals("夜曲", t.title);
        assertEquals("imported", t.source);
        assertEquals(180000L, t.durationMs);
        assertEquals("t1.jpg", t.coverFileName);
    }

    @Test
    public void identifiesKnownMusicPackagesAndSortsByPriority() {
        assertTrue(MusicTrackModel.isKnownMusicPackage("com.netease.cloudmusic"));
        assertTrue(MusicTrackModel.isKnownMusicPackage("com.tencent.qqmusicpad"));
        assertTrue(MusicTrackModel.isKnownMusicPackage("com.android.bbkmusic"));
        assertFalse(MusicTrackModel.isKnownMusicPackage("com.studyworkbench.app"));

        assertTrue(MusicTrackModel.compareMusicAppPriority(
            "com.netease.cloudmusic", "网易云音乐", false,
            "com.example.other", "AAA", true
        ) < 0);
        assertTrue(MusicTrackModel.compareMusicAppPriority(
            "com.example.browser", "ZZZ", true,
            "com.example.button", "AAA", false
        ) < 0);
        assertTrue(MusicTrackModel.compareMusicAppPriority(
            "com.example.a", "Apple", true,
            "com.example.b", "Banana", true
        ) < 0);
    }
}
