package com.studyworkbench.app.music;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class ExternalLyricCaptureTest {
    @Test
    public void isAllowedMusicPackage_blocksNonMusicAndSelfPackages() {
        String self = "com.studyworkbench.app";
        Set<String> active = new HashSet<>(Collections.singletonList("com.example.customplayer"));

        // 负向隐私红线：微信、QQ、短信、系统与自身一律拦截
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage("com.tencent.mm", self, active, ""));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage("com.tencent.mobileqq", self, active, ""));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage("com.android.mms", self, active, ""));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage("com.android.systemui", self, active, ""));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage(self, self, active, self));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage("", self, active, ""));
        assertFalse(ExternalLyricCapture.isAllowedMusicPackage(null, self, active, ""));

        // 正向白名单：主流播放器 / 活跃 MediaSession 包名 / 用户选定默认音乐包名
        assertTrue(ExternalLyricCapture.isAllowedMusicPackage("com.netease.cloudmusic", self, active, ""));
        assertTrue(ExternalLyricCapture.isAllowedMusicPackage("com.tencent.qqmusic", self, active, ""));
        assertTrue(ExternalLyricCapture.isAllowedMusicPackage("com.example.customplayer", self, active, ""));
        assertTrue(ExternalLyricCapture.isAllowedMusicPackage("com.example.preferred", self, active, "com.example.preferred"));
    }

    @Test
    public void sanitizeLiveLyricLine_filtersMetadataUrlsAndPlaceholders() {
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("晴天", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("周杰伦", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("晴天 - 周杰伦", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("周杰伦 - 晴天", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("网易云音乐", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("正在播放", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("", ExternalLyricCapture.sanitizeLiveLyricLine("https://example.com/song", "晴天", "周杰伦", "网易云音乐"));
        assertEquals("故事的小黄花", ExternalLyricCapture.sanitizeLiveLyricLine(" 故事的小黄花\n", "晴天", "周杰伦", "网易云音乐"));
    }
}