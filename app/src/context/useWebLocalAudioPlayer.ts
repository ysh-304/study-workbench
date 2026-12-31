import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeNextTrackIndex, parseWebAudioTitleArtist } from '../core/musicPlayer';
import { DEFAULT_LOCAL_PLAYBACK_STATE } from '../native/musicBridge';
import type {
  LocalMusicPlaybackState,
  MediaBlobRecord,
  MusicPlayMode,
  MusicTrackItem,
} from '../types/models';

interface UseWebLocalAudioPlayerOptions {
  enabled: boolean;
  mediaBlobs: MediaBlobRecord[];
  mediaUrlMap: Map<string, string>;
  initialPlayMode: MusicPlayMode;
  initialVolume: number;
}

/**
 * Web 浏览器预览环境下的本机离线曲库降级播放器：
 * 复用 IndexedDB `mediaBlobs`（`kind === 'audio'`）与 `<audio>` 元素。
 */
export function useWebLocalAudioPlayer({
  enabled,
  mediaBlobs,
  mediaUrlMap,
  initialPlayMode,
  initialVolume,
}: UseWebLocalAudioPlayerOptions) {
  const [state, setState] = useState<LocalMusicPlaybackState>(() => ({
    ...DEFAULT_LOCAL_PLAYBACK_STATE,
    playMode: initialPlayMode,
    volume: initialVolume,
  }));
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const tracks = useMemo<MusicTrackItem[]>(() => {
    if (!enabled) return [];
    return mediaBlobs
      .filter((m) => m.kind === 'audio')
      .map((m) => {
        const parsed = parseWebAudioTitleArtist(m.name);
        return {
          id: m.id,
          title: parsed.title,
          artist: parsed.artist,
          album: '',
          durationMs: 0,
          uri: mediaUrlMap.get(m.id) ?? '',
          source: 'imported' as const,
          folderId: '',
          coverDataUrl: '',
          sizeBytes: m.sizeBytes,
        };
      })
      .filter((t) => Boolean(t.uri));
  }, [enabled, mediaBlobs, mediaUrlMap]);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const el = new Audio();
    el.preload = 'metadata';
    el.volume = stateRef.current.volume;
    el.addEventListener('timeupdate', () => {
      setState((prev) => ({
        ...prev,
        positionMs: Math.round(el.currentTime * 1000),
        durationMs: Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : prev.durationMs,
        updatedAtWallMs: Date.now(),
      }));
    });
    el.addEventListener('play', () => {
      setState((prev) => ({ ...prev, isPlaying: true, error: '', updatedAtWallMs: Date.now() }));
      window.dispatchEvent(new Event('swb:local-music-started'));
    });
    el.addEventListener('pause', () => {
      setState((prev) => ({
        ...prev,
        isPlaying: false,
        positionMs: Math.round(el.currentTime * 1000),
        updatedAtWallMs: Date.now(),
      }));
    });
    el.addEventListener('ended', () => {
      const list = tracksRef.current;
      const curIdx = list.findIndex((t) => t.id === stateRef.current.currentTrackId);
      const nextIdx = computeNextTrackIndex(
        curIdx,
        list.length,
        stateRef.current.playMode,
        1,
        true,
        Math.floor(Math.random() * Math.max(1, list.length)),
      );
      if (nextIdx >= 0 && list[nextIdx]) {
        const nextTrack = list[nextIdx];
        el.src = nextTrack.uri;
        setState((prev) => ({
          ...prev,
          currentTrackId: nextTrack.id,
          positionMs: 0,
          durationMs: 0,
          updatedAtWallMs: Date.now(),
        }));
        void el.play().catch(() => {});
      }
    });
    audioRef.current = el;
    return el;
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
    };
  }, []);

  const playTrack = useCallback(
    (trackId: string) => {
      if (!enabled) return;
      const target = tracksRef.current.find((t) => t.id === trackId) ?? tracksRef.current[0];
      if (!target) return;
      const el = ensureAudio();
      el.src = target.uri;
      el.volume = stateRef.current.volume;
      setState((prev) => ({
        ...prev,
        currentTrackId: target.id,
        positionMs: 0,
        error: '',
        updatedAtWallMs: Date.now(),
      }));
      void el.play().catch(() => {
        setState((prev) => ({ ...prev, isPlaying: false, error: '浏览器拦截自动播放，请再次点击播放' }));
      });
    },
    [enabled, ensureAudio],
  );

  const togglePlayPause = useCallback(() => {
    if (!enabled) return;
    const el = ensureAudio();
    if (!el.src && tracksRef.current[0]) {
      playTrack(tracksRef.current[0].id);
      return;
    }
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }, [enabled, ensureAudio, playTrack]);

  const skip = useCallback(
    (direction: 1 | -1) => {
      if (!enabled) return;
      const list = tracksRef.current;
      if (list.length === 0) return;
      const curIdx = list.findIndex((t) => t.id === stateRef.current.currentTrackId);
      const nextIdx = computeNextTrackIndex(
        curIdx,
        list.length,
        stateRef.current.playMode,
        direction,
        false,
        Math.floor(Math.random() * list.length),
      );
      if (nextIdx >= 0 && list[nextIdx]) playTrack(list[nextIdx].id);
    },
    [enabled, playTrack],
  );

  const seekTo = useCallback((positionMs: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(el.duration)) return;
    const clamped = Math.max(0, Math.min(positionMs, el.duration * 1000));
    el.currentTime = clamped / 1000;
    setState((prev) => ({ ...prev, positionMs: Math.round(clamped), updatedAtWallMs: Date.now() }));
  }, []);

  const setPlayMode = useCallback((mode: MusicPlayMode) => {
    setState((prev) => ({ ...prev, playMode: mode }));
  }, []);

  const setVolume = useCallback((volume: number) => {
    const safe = Math.max(0, Math.min(1, volume));
    if (audioRef.current) audioRef.current.volume = safe;
    setState((prev) => ({ ...prev, volume: safe }));
  }, []);

  return {
    tracks,
    state,
    playTrack,
    togglePlayPause,
    skipNext: () => skip(1),
    skipPrev: () => skip(-1),
    seekTo,
    setPlayMode,
    setVolume,
  };
}
