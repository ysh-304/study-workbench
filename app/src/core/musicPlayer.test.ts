import { describe, expect, it } from 'vitest';
import {
  canLaunchExternalMusicApp,
  clampFloatingPosition,
  computeNextTrackIndex,
  formatMusicTime,
  nextPlayMode,
  normalizeMusicPlayerSettings,
  parseWebAudioTitleArtist,
} from './musicPlayer';

describe('musicPlayer core helpers', () => {
  it('normalizes missing or invalid settings safely', () => {
    expect(normalizeMusicPlayerSettings(undefined)).toEqual({
      windowMode: 'hidden',
      sourceMode: 'local',
      playMode: 'order',
      localVolume: 0.8,
      windowPos: null,
      preferredExternalPackage: '',
      preferredExternalAppName: '',
      onlineLyricsEnabled: true,
      showLyrics: true,
    });
    expect(
      normalizeMusicPlayerSettings({
        windowMode: 'expanded',
        sourceMode: 'external',
        playMode: 'shuffle',
        localVolume: 1.5,
        windowPos: { x: 40.4, y: 120.7 },
        preferredExternalPackage: ' com.netease.cloudmusic ',
        preferredExternalAppName: ' 网易云音乐 ',
        onlineLyricsEnabled: false,
        showLyrics: false,
      }),
    ).toEqual({
      windowMode: 'expanded',
      sourceMode: 'external',
      playMode: 'shuffle',
      localVolume: 1,
      windowPos: { x: 40, y: 121 },
      preferredExternalPackage: 'com.netease.cloudmusic',
      preferredExternalAppName: '网易云音乐',
      onlineLyricsEnabled: false,
      showLyrics: false,
    });
  });

  it('formats durations and cycles play modes', () => {
    expect(formatMusicTime(0)).toBe('00:00');
    expect(formatMusicTime(125_400)).toBe('02:05');
    expect(formatMusicTime(-100)).toBe('00:00');
    expect(nextPlayMode('order')).toBe('single');
    expect(nextPlayMode('single')).toBe('shuffle');
    expect(nextPlayMode('shuffle')).toBe('order');
  });

  it('computes next track index across order, single and shuffle', () => {
    expect(computeNextTrackIndex(1, 3, 'order', 1, false)).toBe(2);
    expect(computeNextTrackIndex(2, 3, 'order', 1, true)).toBe(0);
    expect(computeNextTrackIndex(0, 3, 'order', -1, false)).toBe(2);
    expect(computeNextTrackIndex(1, 3, 'single', 1, true)).toBe(1);
    expect(computeNextTrackIndex(1, 3, 'single', 1, false)).toBe(2);
    expect(computeNextTrackIndex(1, 3, 'shuffle', 1, true, 1)).toBe(2);
    expect(computeNextTrackIndex(0, 0, 'order', 1, true)).toBe(-1);
  });

  it('clamps floating panel coordinates and enforces force-lock whitelist', () => {
    expect(
      clampFloatingPosition({ x: 9999, y: -50 }, { width: 1024, height: 768 }, { width: 340, height: 420 }),
    ).toEqual({ x: 672, y: 12 });

    const allowed = [{ packageName: 'com.netease.cloudmusic', appName: '网易云音乐' }];
    expect(canLaunchExternalMusicApp('com.tencent.qqmusic', false, allowed)).toBe(true);
    expect(canLaunchExternalMusicApp('com.tencent.qqmusic', true, allowed)).toBe(false);
    expect(canLaunchExternalMusicApp('com.netease.cloudmusic', true, allowed)).toBe(true);
    expect(canLaunchExternalMusicApp('', false, allowed)).toBe(false);

    expect(parseWebAudioTitleArtist('Lofi Girl - Midnight Rain.mp3')).toEqual({
      artist: 'Lofi Girl',
      title: 'Midnight Rain',
    });
    expect(parseWebAudioTitleArtist('pure_piano.flac')).toEqual({
      artist: '',
      title: 'pure_piano',
    });
  });
});
