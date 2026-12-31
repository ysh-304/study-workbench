import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_MUSIC_PLAYER_SETTINGS,
  normalizeMusicPlayerSettings,
} from '../core/musicPlayer';
import {
  DEFAULT_EXTERNAL_MUSIC_STATUS,
  DEFAULT_LOCAL_PLAYBACK_STATE,
  isNativeMusicSupported,
  musicBridge,
} from '../native/musicBridge';
import { addAppActiveListener } from '../native/platform';
import type {
  ExternalMusicSession,
  ExternalMusicStatus,
  ExternalWakeState,
  InstalledMusicApp,
  LocalMusicPlaybackState,
  MusicFolderBinding,
  MusicLyricsState,
  MusicPlayMode,
  MusicSourceMode,
  MusicTrackItem,
  MusicWindowMode,
  MusicWindowPosition,
} from '../types/models';
import { useThemeSettings } from './ThemeSettingsContext';
import { useToastActions } from './UiNavContext';
import { useWallpaperLibrary } from './WallpaperLibraryContext';
import { useMusicLyrics } from './useMusicLyrics';
import { useMusicPlayerActions } from './useMusicPlayerActions';
import { useWebLocalAudioPlayer } from './useWebLocalAudioPlayer';

export interface MusicClockValue {
  positionMs: number;
  durationMs: number;
}

type MusicActions = ReturnType<typeof useMusicPlayerActions>;

export interface MusicPlayerContextValue extends MusicActions {
  nativeSupported: boolean;
  sourceMode: MusicSourceMode;
  windowMode: MusicWindowMode;
  windowPos: MusicWindowPosition | null;
  localTracks: MusicTrackItem[];
  localFolders: MusicFolderBinding[];
  localLoading: boolean;
  localState: LocalMusicPlaybackState;
  currentLocalTrack: MusicTrackItem | null;
  externalStatus: ExternalMusicStatus;
  activeExternalSession: ExternalMusicSession | null;
  installedMusicApps: InstalledMusicApp[];
  preferredExternalPackage: string;
  preferredExternalAppName: string;
  wakeState: ExternalWakeState | null;
  isAnyMusicPlaying: boolean;
  activeTitle: string;
  activeArtist: string;
  activeCoverUrl: string;
  onlineLyricsEnabled: boolean;
  showLyrics: boolean;
  lyrics: MusicLyricsState;
  setSourceMode: (mode: MusicSourceMode) => void;
  setWindowMode: (mode: MusicWindowMode) => void;
  setWindowPos: (pos: MusicWindowPosition | null) => void;
  setPreferredExternalApp: (packageName: string, appName: string) => void;
  setOnlineLyricsEnabled: (enabled: boolean) => void;
  setShowLyrics: (show: boolean) => void;
  ensureWebMusicLoaded: () => void;
  importLyricsForLocalTrack: (webFile?: File) => Promise<void>;
  retryOnlineLyrics: () => void;
  adjustLyricOffset: (deltaMs: number) => void;
  togglePreferStatusBar: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);
const MusicClockContext = createContext<MusicClockValue>({ positionMs: 0, durationMs: 0 });

/**
 * 自习室双源音乐播放器全局 Context：
 * 挂载于 App 根部确保跨页面/息屏不断播；高频进度独立置于 MusicClockContext，杜绝重渲染背景。
 */
export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const { settings, updateSettings } = useThemeSettings();
  const { mediaBlobs, mediaUrlMap, ensureAllWebMediaLoaded, importMediaFile, deleteMediaBlob } =
    useWallpaperLibrary();
  const { pushToast } = useToastActions();

  const nativeSupported = isNativeMusicSupported();
  const musicCfg = useMemo(
    () => normalizeMusicPlayerSettings(settings.musicPlayer ?? DEFAULT_MUSIC_PLAYER_SETTINGS),
    [settings.musicPlayer],
  );

  const [nativeTracks, setNativeTracks] = useState<MusicTrackItem[]>([]);
  const [localFolders, setLocalFolders] = useState<MusicFolderBinding[]>([]);
  const [localLoading, setLocalLoading] = useState(false);
  const [nativeState, setNativeState] = useState<LocalMusicPlaybackState>(() => ({
    ...DEFAULT_LOCAL_PLAYBACK_STATE,
    playMode: musicCfg.playMode,
    volume: musicCfg.localVolume,
  }));
  const [externalStatus, setExternalStatus] = useState<ExternalMusicStatus>(
    DEFAULT_EXTERNAL_MUSIC_STATUS,
  );
  const [installedMusicApps, setInstalledMusicApps] = useState<InstalledMusicApp[]>([]);
  const [wakeState, setWakeState] = useState<ExternalWakeState | null>(null);
  const [clock, setClock] = useState<MusicClockValue>({ positionMs: 0, durationMs: 0 });
  const prevNativePlayingRef = useRef(false);
  const wakeClearTimerRef = useRef<number | null>(null);

  const webPlayer = useWebLocalAudioPlayer({
    enabled: !nativeSupported,
    mediaBlobs,
    mediaUrlMap,
    initialPlayMode: musicCfg.playMode,
    initialVolume: musicCfg.localVolume,
  });

  const patchMusicSettings = useCallback(
    (patch: Partial<typeof musicCfg>) => {
      void updateSettings({
        musicPlayer: normalizeMusicPlayerSettings({ ...musicCfg, ...patch }),
      });
    },
    [musicCfg, updateSettings],
  );

  const patchPlayMode = useCallback((mode: MusicPlayMode) => patchMusicSettings({ playMode: mode }), [patchMusicSettings]);
  const patchVolume = useCallback((localVolume: number) => patchMusicSettings({ localVolume }), [patchMusicSettings]);

  useEffect(() => {
    if (!nativeSupported) return;
    let alive = true;
    const hydrate = async () => {
      const [lib, pb, ext, apps] = await Promise.all([
        musicBridge.listLibrary(),
        musicBridge.getPlaybackState(),
        musicBridge.getExternalStatus(),
        musicBridge.listInstalledMusicApps(),
      ]);
      if (!alive) return;
      setLocalFolders(lib.bindings);
      setNativeTracks(lib.tracks);
      setNativeState(pb);
      setExternalStatus(ext);
      setInstalledMusicApps(apps);
      prevNativePlayingRef.current = pb.isPlaying;
    };
    void hydrate();

    const offLocal = musicBridge.addLocalStateListener((next) => {
      if (!alive) return;
      if (next.isPlaying && !prevNativePlayingRef.current) {
        window.dispatchEvent(new Event('swb:local-music-started'));
      }
      prevNativePlayingRef.current = next.isPlaying;
      setNativeState(next);
    });
    const offExt = musicBridge.addExternalStateListener((next) => {
      if (alive) setExternalStatus(next);
    });
    const offWake = musicBridge.addExternalWakeListener((ev) => {
      if (!alive) return;
      if (wakeClearTimerRef.current !== null) {
        window.clearTimeout(wakeClearTimerRef.current);
        wakeClearTimerRef.current = null;
      }
      setWakeState(ev);
      if (ev.phase !== 'background-trying' && ev.phase !== 'cold-launching') {
        wakeClearTimerRef.current = window.setTimeout(() => {
          wakeClearTimerRef.current = null;
          setWakeState(null);
        }, 4200);
      }
    });
    const offActive = addAppActiveListener((isActive) => {
      if (!isActive || !alive) return;
      void musicBridge.getExternalStatus().then((s) => alive && setExternalStatus(s));
      void musicBridge.getPlaybackState().then((s) => alive && setNativeState(s));
    });
    return () => {
      alive = false;
      offLocal();
      offExt();
      offWake();
      offActive();
      if (wakeClearTimerRef.current !== null) {
        window.clearTimeout(wakeClearTimerRef.current);
        wakeClearTimerRef.current = null;
      }
    };
  }, [nativeSupported]);

  const ensureWebMusicLoaded = useCallback(() => {
    if (!nativeSupported) void ensureAllWebMediaLoaded();
  }, [ensureAllWebMediaLoaded, nativeSupported]);

  const localTracks = nativeSupported ? nativeTracks : webPlayer.tracks;
  const localState = nativeSupported ? nativeState : webPlayer.state;
  const currentLocalTrack = useMemo(
    () => localTracks.find((t) => t.id === localState.currentTrackId) ?? localTracks[0] ?? null,
    [localState.currentTrackId, localTracks],
  );
  const activeExternalSession = useMemo(() => {
    if (externalStatus.sessions.length === 0) return null;
    return (
      externalStatus.sessions.find((s) => s.packageName === externalStatus.selectedPackage) ??
      externalStatus.sessions.find((s) => s.isPlaying) ??
      externalStatus.sessions[0] ??
      null
    );
  }, [externalStatus.selectedPackage, externalStatus.sessions]);

  useEffect(() => {
    const useExt = musicCfg.sourceMode === 'external' && activeExternalSession !== null;
    const basePos = useExt ? activeExternalSession.positionMs : localState.positionMs;
    const baseDur = useExt ? activeExternalSession.durationMs : localState.durationMs;
    const baseTs = useExt ? activeExternalSession.updatedAtWallMs : localState.updatedAtWallMs;
    const playing = useExt ? activeExternalSession.isPlaying : localState.isPlaying;

    const compute = () => {
      const elapsed = playing && baseTs > 0 ? Math.max(0, Date.now() - baseTs) : 0;
      const nextPos = baseDur > 0 ? Math.min(baseDur, basePos + elapsed) : basePos + elapsed;
      setClock({ positionMs: nextPos, durationMs: baseDur });
    };
    compute();
    if (!playing) return;
    const id = window.setInterval(compute, 250);
    return () => window.clearInterval(id);
  }, [
    activeExternalSession,
    localState.durationMs,
    localState.isPlaying,
    localState.positionMs,
    localState.updatedAtWallMs,
    musicCfg.sourceMode,
  ]);

  const isAnyMusicPlaying = Boolean(localState.isPlaying || activeExternalSession?.isPlaying);
  const showingExt =
    activeExternalSession !== null &&
    (activeExternalSession.isPlaying ||
      (musicCfg.sourceMode === 'external' && !localState.isPlaying));

  const preferredExternalPackage = musicCfg.preferredExternalPackage ?? '';
  const preferredExternalAppName = musicCfg.preferredExternalAppName ?? '';

  const resolveWakeTargetPackage = useCallback(
    () =>
      activeExternalSession?.packageName ||
      preferredExternalPackage ||
      installedMusicApps[0]?.packageName ||
      '',
    [activeExternalSession?.packageName, installedMusicApps, preferredExternalPackage],
  );

  const actions = useMusicPlayerActions({
    nativeSupported,
    showingExt,
    webPlayer,
    patchPlayMode,
    patchVolume,
    pushToast,
    importMediaFile,
    deleteMediaBlob,
    setLocalFolders,
    setNativeTracks,
    setLocalLoading,
    setNativeState,
    setExternalStatus,
    setInstalledMusicApps,
    resolveWakeTargetPackage,
  });

  const setPreferredExternalApp = useCallback(
    (packageName: string, appName: string) => {
      patchMusicSettings({ preferredExternalPackage: packageName, preferredExternalAppName: appName });
    },
    [patchMusicSettings],
  );

  const onlineLyricsEnabled = musicCfg.onlineLyricsEnabled !== false;
  const showLyrics = musicCfg.showLyrics !== false;
  const lyricsCtrl = useMusicLyrics({
    nativeSupported,
    sourceMode: musicCfg.sourceMode,
    currentLocalTrack,
    activeExternalSession,
    onlineLyricsEnabled,
    pushToast,
  });

  const activeTitle = showingExt
    ? activeExternalSession.title || activeExternalSession.appName
    : currentLocalTrack?.title || '';
  const activeArtist = showingExt
    ? activeExternalSession.artist || activeExternalSession.appName
    : currentLocalTrack?.artist || '';
  const activeCoverUrl = showingExt
    ? activeExternalSession.coverDataUrl
    : currentLocalTrack?.coverDataUrl || '';

  const value = useMemo<MusicPlayerContextValue>(
    () => ({
      nativeSupported,
      sourceMode: musicCfg.sourceMode,
      windowMode: musicCfg.windowMode,
      windowPos: musicCfg.windowPos,
      localTracks,
      localFolders,
      localLoading,
      localState,
      currentLocalTrack,
      externalStatus,
      activeExternalSession,
      installedMusicApps,
      preferredExternalPackage,
      preferredExternalAppName,
      wakeState,
      isAnyMusicPlaying,
      activeTitle,
      activeArtist,
      activeCoverUrl,
      onlineLyricsEnabled,
      showLyrics,
      lyrics: lyricsCtrl.lyrics,
      setSourceMode: (sourceMode) => patchMusicSettings({ sourceMode }),
      setWindowMode: (windowMode) => patchMusicSettings({ windowMode }),
      setWindowPos: (windowPos) => patchMusicSettings({ windowPos }),
      setPreferredExternalApp,
      setOnlineLyricsEnabled: (enabled) => patchMusicSettings({ onlineLyricsEnabled: enabled }),
      setShowLyrics: (show) => patchMusicSettings({ showLyrics: show }),
      ensureWebMusicLoaded,
      importLyricsForLocalTrack: lyricsCtrl.importLyricsForLocalTrack,
      retryOnlineLyrics: lyricsCtrl.retryOnlineLyrics,
      adjustLyricOffset: lyricsCtrl.adjustLyricOffset,
      togglePreferStatusBar: lyricsCtrl.togglePreferStatusBar,
      ...actions,
    }),
    [
      actions,
      activeArtist,
      activeCoverUrl,
      activeExternalSession,
      activeTitle,
      currentLocalTrack,
      ensureWebMusicLoaded,
      externalStatus,
      installedMusicApps,
      isAnyMusicPlaying,
      localFolders,
      localLoading,
      localState,
      localTracks,
      lyricsCtrl.adjustLyricOffset,
      lyricsCtrl.importLyricsForLocalTrack,
      lyricsCtrl.lyrics,
      lyricsCtrl.retryOnlineLyrics,
      lyricsCtrl.togglePreferStatusBar,
      musicCfg.sourceMode,
      musicCfg.windowMode,
      musicCfg.windowPos,
      nativeSupported,
      onlineLyricsEnabled,
      patchMusicSettings,
      preferredExternalAppName,
      preferredExternalPackage,
      setPreferredExternalApp,
      showLyrics,
      wakeState,
    ],
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      <MusicClockContext.Provider value={clock}>{children}</MusicClockContext.Provider>
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) throw new Error('useMusicPlayer 必须在 MusicPlayerProvider 内使用');
  return ctx;
}

export function useMusicClock(): MusicClockValue {
  return useContext(MusicClockContext);
}
