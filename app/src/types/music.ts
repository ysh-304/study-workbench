export type MusicSourceMode = 'local' | 'external';
export type MusicPlayMode = 'order' | 'single' | 'shuffle';
export type MusicWindowMode = 'hidden' | 'mini' | 'expanded';

export interface MusicWindowPosition {
  x: number;
  y: number;
}

export interface MusicPlayerSettings {
  windowMode: MusicWindowMode;
  sourceMode: MusicSourceMode;
  playMode: MusicPlayMode;
  localVolume: number;
  windowPos: MusicWindowPosition | null;
  preferredExternalPackage?: string;
  preferredExternalAppName?: string;
  onlineLyricsEnabled?: boolean;
  showLyrics?: boolean;
}

export interface InstalledMusicApp {
  packageName: string;
  appName: string;
  supportsBrowser: boolean;
  supportsMediaButton: boolean;
}

export type ExternalWakePhase =
  | 'idle'
  | 'session-started'
  | 'background-trying'
  | 'background-started'
  | 'cold-launching'
  | 'cold-returned'
  | 'cold-manual-return'
  | 'blocked-or-idle';

export interface ExternalWakeState {
  phase: ExternalWakePhase;
  message: string;
  packageName: string;
}

export interface MusicTrackItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  uri: string;
  source: 'folder' | 'imported';
  folderId: string;
  coverDataUrl: string;
  sizeBytes: number;
  hasLrc?: boolean;
}

export interface MusicFolderBinding {
  folderId: string;
  displayName: string;
  itemCount: number;
  lastScannedAt: number;
}

export interface LocalMusicPlaybackState {
  currentTrackId: string;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  updatedAtWallMs: number;
  playMode: MusicPlayMode;
  volume: number;
  error: string;
}

export interface ExternalMusicSession {
  packageName: string;
  appName: string;
  title: string;
  artist: string;
  coverDataUrl: string;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  updatedAtWallMs: number;
  canSeek: boolean;
  canSkipNext: boolean;
  canSkipPrev: boolean;
}

export interface ExternalMusicStatus {
  supported: boolean;
  permissionGranted: boolean;
  selectedPackage: string;
  systemVolume: number;
  sessions: ExternalMusicSession[];
}

export interface LyricLine {
  timeMs: number;
  text: string;
  translation?: string;
}

export type MusicLyricsSource =
  | 'none'
  | 'local-lrc'
  | 'embedded'
  | 'online-lrclib'
  | 'online-netease'
  | 'status-bar';

export interface ExternalLiveLyricSnapshot {
  packageName: string;
  line: string;
  previousLine: string;
  updatedAtWallMs: number;
}

export interface TrackLyricsPayload {
  found: boolean;
  source: MusicLyricsSource;
  rawLyrics: string;
  cancelled?: boolean;
}

export interface OnlineLyricsPayload {
  found: boolean;
  source: MusicLyricsSource;
  syncedLyrics: string;
  plainLyrics: string;
  fromCache: boolean;
}

export interface MusicLyricsState {
  source: MusicLyricsSource;
  lines: LyricLine[];
  plainText: string;
  hasTimestamps: boolean;
  loading: boolean;
  offsetMs: number;
  statusBarLine: string;
  statusBarPrevLine: string;
  statusBarActive: boolean;
  preferStatusBar: boolean;
  displayMode: 'synced' | 'plain' | 'status-bar' | 'empty';
}
