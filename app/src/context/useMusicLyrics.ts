import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeLyricTrackKey, parseLrc, type ParsedLyricsResult } from '../core/lyrics';
import { DEFAULT_EXTERNAL_LIVE_LYRIC, musicBridge } from '../native/musicBridge';
import type {
  ExternalLiveLyricSnapshot,
  ExternalMusicSession,
  MusicLyricsSource,
  MusicLyricsState,
  MusicSourceMode,
  MusicTrackItem,
} from '../types/models';
import type { ToastMessage } from './UiNavContext';

interface UseMusicLyricsOptions {
  nativeSupported: boolean;
  sourceMode: MusicSourceMode;
  currentLocalTrack: MusicTrackItem | null;
  activeExternalSession: ExternalMusicSession | null;
  onlineLyricsEnabled: boolean;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
}

const EMPTY_PARSED: ParsedLyricsResult = { lines: [], plainText: '', hasTimestamps: false };

/**
 * 双通道实时歌词状态机：
 * - 本机曲库：本地/同目录 .lrc → 音频内嵌标签 → 可选联网补全（用户手动触发）
 * - 外部音乐：白名单状态栏实时歌词推送 + 可选联网 LRC 多行滚动（磁盘缓存），支持双通道一键切换
 */
export function useMusicLyrics({
  nativeSupported,
  sourceMode,
  currentLocalTrack,
  activeExternalSession,
  onlineLyricsEnabled,
  pushToast,
}: UseMusicLyricsOptions) {
  const [source, setSource] = useState<MusicLyricsSource>('none');
  const [parsed, setParsed] = useState<ParsedLyricsResult>(EMPTY_PARSED);
  const [loading, setLoading] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);
  const [preferStatusBar, setPreferStatusBar] = useState(false);
  const [liveSnap, setLiveSnap] = useState<ExternalLiveLyricSnapshot>(DEFAULT_EXTERNAL_LIVE_LYRIC);

  const webLrcMapRef = useRef<Map<string, string>>(new Map());
  const reqGenRef = useRef(0);

  useEffect(() => {
    if (!nativeSupported) return;
    let alive = true;
    void musicBridge.getExternalLiveLyric().then((snap) => {
      if (alive) setLiveSnap(snap);
    });
    const off = musicBridge.addExternalLyricListener((snap) => {
      if (alive) setLiveSnap(snap);
    });
    return () => {
      alive = false;
      off();
    };
  }, [nativeSupported]);

  const activeTrackKey = useMemo(() => {
    if (sourceMode === 'local' && currentLocalTrack) {
      return normalizeLyricTrackKey(
        'local',
        currentLocalTrack.id,
        currentLocalTrack.title,
        currentLocalTrack.artist,
      );
    }
    if (sourceMode === 'external' && activeExternalSession?.title) {
      return normalizeLyricTrackKey(
        'external',
        activeExternalSession.packageName,
        activeExternalSession.title,
        activeExternalSession.artist,
      );
    }
    return '';
  }, [
    activeExternalSession?.artist,
    activeExternalSession?.packageName,
    activeExternalSession?.title,
    currentLocalTrack,
    sourceMode,
  ]);

  const loadLyricsForCurrentTrack = useCallback(
    async (forceOnline = false) => {
      const gen = ++reqGenRef.current;
      if (!activeTrackKey) {
        setLoading(false);
        setSource('none');
        setParsed(EMPTY_PARSED);
        return;
      }

      if (sourceMode === 'local' && currentLocalTrack) {
        if (!nativeSupported) {
          const webRaw = webLrcMapRef.current.get(currentLocalTrack.id) ?? '';
          if (webRaw) {
            setParsed(parseLrc(webRaw));
            setSource('local-lrc');
          } else {
            setParsed(EMPTY_PARSED);
            setSource('none');
          }
          setLoading(false);
          return;
        }
        setLoading(true);
        try {
          if (!forceOnline) {
            const localRes = await musicBridge.getTrackLyrics(currentLocalTrack.id);
            if (reqGenRef.current !== gen) return;
            if (localRes.found && localRes.rawLyrics.trim()) {
              setParsed(parseLrc(localRes.rawLyrics));
              setSource(localRes.source === 'embedded' ? 'embedded' : 'local-lrc');
              setLoading(false);
              return;
            }
          }
          if (forceOnline && onlineLyricsEnabled) {
            const onlineRes = await musicBridge.fetchOnlineLyrics({
              title: currentLocalTrack.title,
              artist: currentLocalTrack.artist,
              durationMs: currentLocalTrack.durationMs,
              allowNetwork: true,
              forceRefresh: true,
            });
            if (reqGenRef.current !== gen) return;
            if (onlineRes.found) {
              const raw = onlineRes.syncedLyrics || onlineRes.plainLyrics;
              setParsed(parseLrc(raw));
              setSource(onlineRes.source);
              setLoading(false);
              return;
            }
            pushToast('未匹配到在线歌词', 'info');
          }
          setParsed(EMPTY_PARSED);
          setSource('none');
        } catch {
          if (reqGenRef.current !== gen) return;
          setParsed(EMPTY_PARSED);
          setSource('none');
        } finally {
          if (reqGenRef.current === gen) setLoading(false);
        }
        return;
      }

      if (sourceMode === 'external' && activeExternalSession?.title) {
        if (!nativeSupported) {
          setLoading(false);
          setParsed(EMPTY_PARSED);
          setSource('none');
          return;
        }
        setLoading(true);
        try {
          const onlineRes = await musicBridge.fetchOnlineLyrics({
            title: activeExternalSession.title,
            artist: activeExternalSession.artist,
            durationMs: activeExternalSession.durationMs,
            allowNetwork: onlineLyricsEnabled || forceOnline,
            forceRefresh: forceOnline,
          });
          if (reqGenRef.current !== gen) return;
          if (onlineRes.found) {
            const raw = onlineRes.syncedLyrics || onlineRes.plainLyrics;
            setParsed(parseLrc(raw));
            setSource(onlineRes.source);
          } else {
            setParsed(EMPTY_PARSED);
            setSource('none');
            if (forceOnline) pushToast('暂未查到该歌曲的在线歌词', 'info');
          }
        } catch {
          if (reqGenRef.current !== gen) return;
          setParsed(EMPTY_PARSED);
          setSource('none');
        } finally {
          if (reqGenRef.current === gen) setLoading(false);
        }
      }
    },
    [
      activeExternalSession?.artist,
      activeExternalSession?.durationMs,
      activeExternalSession?.title,
      activeTrackKey,
      currentLocalTrack,
      nativeSupported,
      onlineLyricsEnabled,
      pushToast,
      sourceMode,
    ],
  );

  // 切歌时重置微调偏移并异步加载歌词
  useEffect(() => {
    setOffsetMs(0);
    setParsed(EMPTY_PARSED);
    setSource('none');
    void loadLyricsForCurrentTrack(false);
  }, [activeTrackKey, loadLyricsForCurrentTrack]);

  const importLyricsForLocalTrack = useCallback(
    async (webFile?: File) => {
      if (!currentLocalTrack) {
        pushToast('请先选择一首本机曲目', 'info');
        return;
      }
      if (!nativeSupported) {
        if (!webFile) return;
        const text = await webFile.text();
        webLrcMapRef.current.set(currentLocalTrack.id, text);
        setParsed(parseLrc(text));
        setSource('local-lrc');
        setOffsetMs(0);
        pushToast('已导入歌词（网页预览内存生效）', 'success');
        return;
      }
      try {
        const res = await musicBridge.importLyricsForTrack(currentLocalTrack.id);
        if (res.cancelled) return;
        if (res.found && res.rawLyrics.trim()) {
          setParsed(parseLrc(res.rawLyrics));
          setSource('local-lrc');
          setOffsetMs(0);
          pushToast(`已为「${currentLocalTrack.title}」绑定本地歌词`, 'success');
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '导入歌词失败', 'error');
      }
    },
    [currentLocalTrack, nativeSupported, pushToast],
  );

  const retryOnlineLyrics = useCallback(() => {
    void loadLyricsForCurrentTrack(true);
  }, [loadLyricsForCurrentTrack]);

  const adjustLyricOffset = useCallback((deltaMs: number) => {
    setOffsetMs((prev) => Math.max(-15_000, Math.min(15_000, prev + deltaMs)));
  }, []);

  const togglePreferStatusBar = useCallback(() => {
    setPreferStatusBar((prev) => !prev);
  }, []);

  const statusBarActive = Boolean(sourceMode === 'external' && liveSnap.line.trim());

  const lyrics = useMemo<MusicLyricsState>(() => {
    let displayMode: MusicLyricsState['displayMode'] = 'empty';
    if (statusBarActive && (preferStatusBar || !parsed.hasTimestamps)) {
      displayMode = 'status-bar';
    } else if (parsed.hasTimestamps && parsed.lines.length > 0) {
      displayMode = 'synced';
    } else if (parsed.plainText) {
      displayMode = 'plain';
    } else if (statusBarActive) {
      displayMode = 'status-bar';
    }
    return {
      source: displayMode === 'status-bar' ? 'status-bar' : source,
      lines: parsed.lines,
      plainText: parsed.plainText,
      hasTimestamps: parsed.hasTimestamps,
      loading,
      offsetMs,
      statusBarLine: liveSnap.line,
      statusBarPrevLine: liveSnap.previousLine,
      statusBarActive,
      preferStatusBar,
      displayMode,
    };
  }, [liveSnap.line, liveSnap.previousLine, loading, offsetMs, parsed, preferStatusBar, source, statusBarActive]);

  return {
    lyrics,
    importLyricsForLocalTrack,
    retryOnlineLyrics,
    adjustLyricOffset,
    togglePreferStatusBar,
  };
}
