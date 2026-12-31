import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  ExternalLiveLyricSnapshot,
  ExternalMusicStatus,
  ExternalWakeState,
  InstalledMusicApp,
  LocalMusicPlaybackState,
  MusicFolderBinding,
  MusicPlayMode,
  MusicTrackItem,
  OnlineLyricsPayload,
  TrackLyricsPayload,
} from '../types/models';
import { isNativeAndroid } from './platform';

export interface MusicLibraryResponse {
  bindings: MusicFolderBinding[];
  tracks: MusicTrackItem[];
  cancelled?: boolean;
  addedFolderId?: string;
  item?: MusicTrackItem;
}

export type ExternalControlAction = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek';

interface MusicPlayerPluginContract {
  listLibrary(): Promise<MusicLibraryResponse>;
  pickMusicFolder(): Promise<MusicLibraryResponse>;
  refreshMusicFolders(): Promise<MusicLibraryResponse>;
  removeMusicFolder(options: { folderId: string }): Promise<MusicLibraryResponse>;
  importAudioFile(): Promise<MusicLibraryResponse>;
  deleteImportedTrack(options: { id: string }): Promise<MusicLibraryResponse>;
  getPlaybackState(): Promise<LocalMusicPlaybackState>;
  playTrack(options: { trackId: string }): Promise<LocalMusicPlaybackState>;
  togglePlayPause(): Promise<LocalMusicPlaybackState>;
  seekTo(options: { positionMs: number }): Promise<LocalMusicPlaybackState>;
  skipNext(): Promise<LocalMusicPlaybackState>;
  skipPrev(): Promise<LocalMusicPlaybackState>;
  setPlayMode(options: { mode: MusicPlayMode }): Promise<LocalMusicPlaybackState>;
  setLocalVolume(options: { volume: number }): Promise<LocalMusicPlaybackState>;
  stopLocalPlayback(): Promise<LocalMusicPlaybackState>;
  getExternalStatus(): Promise<ExternalMusicStatus>;
  openNotificationListenerSettings(): Promise<{ opened: boolean }>;
  selectExternalSession(options: { packageName: string }): Promise<ExternalMusicStatus>;
  controlExternal(options: {
    action: ExternalControlAction;
    positionMs?: number;
  }): Promise<ExternalMusicStatus & { dispatched?: boolean }>;
  setSystemMusicVolume(options: { volume: number }): Promise<{ systemVolume: number }>;
  listInstalledMusicApps(): Promise<{ apps: InstalledMusicApp[] }>;
  wakeAndPlayExternal(options: {
    packageName: string;
    allowColdLaunchFallback: boolean;
  }): Promise<ExternalMusicStatus>;
  getTrackLyrics(options: { trackId: string }): Promise<TrackLyricsPayload>;
  importLyricsForTrack(options: { trackId: string }): Promise<TrackLyricsPayload>;
  getExternalLiveLyric(): Promise<ExternalLiveLyricSnapshot>;
  fetchOnlineLyrics(options: {
    title: string;
    artist: string;
    durationMs: number;
    allowNetwork: boolean;
    forceRefresh: boolean;
  }): Promise<OnlineLyricsPayload>;
  addListener(
    eventName: 'localStateChanged',
    listenerFunc: (state: LocalMusicPlaybackState) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'externalStateChanged',
    listenerFunc: (status: ExternalMusicStatus) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'externalWakeStateChanged',
    listenerFunc: (state: ExternalWakeState) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'externalLyricChanged',
    listenerFunc: (snapshot: ExternalLiveLyricSnapshot) => void,
  ): Promise<PluginListenerHandle>;
}

const MusicPlayer = registerPlugin<MusicPlayerPluginContract>('MusicPlayer');

export const DEFAULT_LOCAL_PLAYBACK_STATE: LocalMusicPlaybackState = {
  currentTrackId: '',
  isPlaying: false,
  positionMs: 0,
  durationMs: 0,
  updatedAtWallMs: 0,
  playMode: 'order',
  volume: 0.8,
  error: '',
};

export const DEFAULT_EXTERNAL_MUSIC_STATUS: ExternalMusicStatus = {
  supported: false,
  permissionGranted: false,
  selectedPackage: '',
  systemVolume: 0.6,
  sessions: [],
};

export const DEFAULT_EXTERNAL_LIVE_LYRIC: ExternalLiveLyricSnapshot = {
  packageName: '',
  line: '',
  previousLine: '',
  updatedAtWallMs: 0,
};

const EMPTY_TRACK_LYRICS: TrackLyricsPayload = {
  found: false,
  source: 'none',
  rawLyrics: '',
};

const EMPTY_ONLINE_LYRICS: OnlineLyricsPayload = {
  found: false,
  source: 'none',
  syncedLyrics: '',
  plainLyrics: '',
  fromCache: false,
};

export function isNativeMusicSupported(): boolean {
  return isNativeAndroid();
}

export const musicBridge = {
  async listLibrary(): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [] };
    return MusicPlayer.listLibrary();
  },
  async pickMusicFolder(): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [], cancelled: true };
    return MusicPlayer.pickMusicFolder();
  },
  async refreshMusicFolders(): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [] };
    return MusicPlayer.refreshMusicFolders();
  },
  async removeMusicFolder(folderId: string): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [] };
    return MusicPlayer.removeMusicFolder({ folderId });
  },
  async importAudioFile(): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [], cancelled: true };
    return MusicPlayer.importAudioFile();
  },
  async deleteImportedTrack(id: string): Promise<MusicLibraryResponse> {
    if (!isNativeAndroid()) return { bindings: [], tracks: [] };
    return MusicPlayer.deleteImportedTrack({ id });
  },
  async getPlaybackState(): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.getPlaybackState();
  },
  async playTrack(trackId: string): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.playTrack({ trackId });
  },
  async togglePlayPause(): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.togglePlayPause();
  },
  async seekTo(positionMs: number): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.seekTo({ positionMs });
  },
  async skipNext(): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.skipNext();
  },
  async skipPrev(): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.skipPrev();
  },
  async setPlayMode(mode: MusicPlayMode): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.setPlayMode({ mode });
  },
  async setLocalVolume(volume: number): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.setLocalVolume({ volume });
  },
  async stopLocalPlayback(): Promise<LocalMusicPlaybackState> {
    if (!isNativeAndroid()) return DEFAULT_LOCAL_PLAYBACK_STATE;
    return MusicPlayer.stopLocalPlayback();
  },
  async getExternalStatus(): Promise<ExternalMusicStatus> {
    if (!isNativeAndroid()) return DEFAULT_EXTERNAL_MUSIC_STATUS;
    return MusicPlayer.getExternalStatus();
  },
  async openNotificationListenerSettings(): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    const res = await MusicPlayer.openNotificationListenerSettings();
    return Boolean(res.opened);
  },
  async selectExternalSession(packageName: string): Promise<ExternalMusicStatus> {
    if (!isNativeAndroid()) return DEFAULT_EXTERNAL_MUSIC_STATUS;
    return MusicPlayer.selectExternalSession({ packageName });
  },
  async controlExternal(
    action: ExternalControlAction,
    positionMs?: number,
  ): Promise<ExternalMusicStatus & { dispatched?: boolean }> {
    if (!isNativeAndroid()) return { ...DEFAULT_EXTERNAL_MUSIC_STATUS, dispatched: false };
    return MusicPlayer.controlExternal({ action, positionMs });
  },
  async setSystemMusicVolume(volume: number): Promise<number> {
    if (!isNativeAndroid()) return volume;
    const res = await MusicPlayer.setSystemMusicVolume({ volume });
    return res.systemVolume;
  },
  async listInstalledMusicApps(): Promise<InstalledMusicApp[]> {
    if (!isNativeAndroid()) return [];
    const res = await MusicPlayer.listInstalledMusicApps();
    return Array.isArray(res.apps) ? res.apps : [];
  },
  async wakeAndPlayExternal(
    packageName: string,
    allowColdLaunchFallback: boolean,
  ): Promise<ExternalMusicStatus> {
    if (!isNativeAndroid()) return DEFAULT_EXTERNAL_MUSIC_STATUS;
    return MusicPlayer.wakeAndPlayExternal({ packageName, allowColdLaunchFallback });
  },
  async getTrackLyrics(trackId: string): Promise<TrackLyricsPayload> {
    if (!isNativeAndroid() || !trackId) return EMPTY_TRACK_LYRICS;
    return MusicPlayer.getTrackLyrics({ trackId });
  },
  async importLyricsForTrack(trackId: string): Promise<TrackLyricsPayload> {
    if (!isNativeAndroid() || !trackId) return { ...EMPTY_TRACK_LYRICS, cancelled: true };
    return MusicPlayer.importLyricsForTrack({ trackId });
  },
  async getExternalLiveLyric(): Promise<ExternalLiveLyricSnapshot> {
    if (!isNativeAndroid()) return DEFAULT_EXTERNAL_LIVE_LYRIC;
    return MusicPlayer.getExternalLiveLyric();
  },
  async fetchOnlineLyrics(options: {
    title: string;
    artist: string;
    durationMs: number;
    allowNetwork: boolean;
    forceRefresh?: boolean;
  }): Promise<OnlineLyricsPayload> {
    if (!isNativeAndroid() || !options.title.trim()) return EMPTY_ONLINE_LYRICS;
    return MusicPlayer.fetchOnlineLyrics({
      title: options.title,
      artist: options.artist,
      durationMs: Math.max(0, Math.round(options.durationMs || 0)),
      allowNetwork: options.allowNetwork,
      forceRefresh: Boolean(options.forceRefresh),
    });
  },
  addExternalLyricListener(listener: (snapshot: ExternalLiveLyricSnapshot) => void): () => void {
    if (!isNativeAndroid()) return () => {};
    let handle: PluginListenerHandle | null = null;
    let disposed = false;
    void MusicPlayer.addListener('externalLyricChanged', listener)
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove();
    };
  },
  addExternalWakeListener(listener: (state: ExternalWakeState) => void): () => void {
    if (!isNativeAndroid()) return () => {};
    let handle: PluginListenerHandle | null = null;
    let disposed = false;
    void MusicPlayer.addListener('externalWakeStateChanged', listener)
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove();
    };
  },
  addLocalStateListener(listener: (state: LocalMusicPlaybackState) => void): () => void {
    if (!isNativeAndroid()) return () => {};
    let handle: PluginListenerHandle | null = null;
    let disposed = false;
    void MusicPlayer.addListener('localStateChanged', listener)
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove();
    };
  },
  addExternalStateListener(listener: (status: ExternalMusicStatus) => void): () => void {
    if (!isNativeAndroid()) return () => {};
    let handle: PluginListenerHandle | null = null;
    let disposed = false;
    void MusicPlayer.addListener('externalStateChanged', listener)
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove();
    };
  },
};
