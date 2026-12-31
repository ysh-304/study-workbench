package com.studyworkbench.app.music;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class OnlineLyricsFetcherTest {
    @Test
    public void scoreLrclibCandidate_prefersSyncedMatchingDuration() {
        int best = OnlineLyricsFetcher.scoreLrclibCandidate(true, true, "晴天", "晴天", 269L, 269L);
        int plain = OnlineLyricsFetcher.scoreLrclibCandidate(false, true, "晴天", "晴天", 269L, 269L);
        int wrongDur = OnlineLyricsFetcher.scoreLrclibCandidate(true, true, "晴天", "晴天", 350L, 269L);
        int empty = OnlineLyricsFetcher.scoreLrclibCandidate(false, false, "晴天", "晴天", 269L, 269L);

        assertTrue(best > plain);
        assertTrue(best > wrongDur);
        assertEquals(Integer.MIN_VALUE, empty);
    }

    @Test
    public void mergeLrcAndTranslation_combinesMatchingTimestampsWithinTolerance() {
        String main = "[00:01.00]Hello world\n[00:05.20]Good night\n[00:10.00] ";
        String trans = "[00:01.04]你好世界\n[00:05.20]晚安\n[00:08.00]//";
        String merged = OnlineLyricsFetcher.mergeLrcAndTranslation(main, trans);
        assertTrue(merged.contains("[00:01.00]Hello world\n[00:01.00]你好世界"));
        assertTrue(merged.contains("[00:05.20]Good night\n[00:05.20]晚安"));
        assertEquals(main.trim(), OnlineLyricsFetcher.mergeLrcAndTranslation(main, ""));
        assertEquals("", OnlineLyricsFetcher.mergeLrcAndTranslation("", trans));
    }
}