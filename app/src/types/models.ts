export type BuiltinToggleableModuleId = 'focus' | 'todos' | 'notes' | 'checkin';

export type ModuleId = 'dashboard' | BuiltinToggleableModuleId | 'settings';

export type DashboardCardId =
  | 'builtin:focus'
  | 'builtin:todos'
  | 'builtin:notes'
  | 'builtin:checkin'
  | 'builtin:heatmap';

export interface DashboardCardConfig {
  id: DashboardCardId;
  visible: boolean;
  span: 6 | 12;
  rows: 1 | 2;
}

export interface DashboardSettings {
  showKpi: boolean;
  cards: DashboardCardConfig[];
}

export type ThemeMode = 'light' | 'dark' | 'system';

export type AccentPreset = 'sky' | 'indigo' | 'emerald' | 'amber';

export type GlobalWallpaperSource = 'none' | 'builtin' | 'local' | 'folder' | 'system-live';

export type WallpaperCatalogTab = 'all' | 'builtin' | 'local' | 'folder' | 'system';

export type WallpaperOriginTag =
  | 'mpkg-video'
  | 'mpkg-gif'
  | 'mpkg-image'
  | 'steam-video'
  | 'folder-video'
  | 'folder-gif'
  | 'folder-image'
  | 'local-video'
  | 'local-gif'
  | 'local-image';

export interface GlobalWallpaperSettings {
  source: GlobalWallpaperSource;
  selectedId: string;
  backdropDim: number;
  glassBlurPx: number;
  glassOpacity: number;
  reduceBlur: boolean;
}

export interface FolderWallpaperItem {
  id: string;
  folderId: string;
  title: string;
  mediaKind: 'image' | 'video';
  originTag: WallpaperOriginTag;
  mediaUrl: string;
  thumbUrl: string | null;
  sizeBytes: number;
  optimized?: boolean;
}

export interface NativeWallpaperItem {
  id: string;
  title: string;
  mediaKind: 'image' | 'video';
  originTag: WallpaperOriginTag;
  mimeType: string;
  mediaUrl: string;
  thumbUrl: string | null;
  sizeBytes: number;
  optimized: boolean;
  createdAt: number;
}

export type TranscodePhase =
  | 'probing'
  | 'extracting'
  | 'transcoding'
  | 'finalizing'
  | 'done'
  | 'cancelled'
  | 'error';

export type TranscodeTargetFormat = 'mp4' | 'webm';

export interface TranscodeProgressEvent {
  id: string;
  phase: TranscodePhase;
  percent: number;
  message: string;
}

export interface TranscodeFailedRecord {
  id: string;
  title: string;
  reason: string;
  failedAt: number;
}

export interface TranscodeRecoveryState {
  recovered: boolean;
  crashedId: string;
  title: string;
  reason: string;
  crashedAt: number;
  failedRecords: TranscodeFailedRecord[];
}

export interface CrashDiagnosticsReport {
  hasRecords: boolean;
  summary: string;
  reportText: string;
  generatedAt: number;
}

export interface WallpaperFolderBinding {
  folderId: string;
  displayName: string;
  itemCount: number;
  skippedSceneCount: number;
  lastScannedAt: number;
}

export interface SystemWallpaperStatus {
  supported: boolean;
  passthroughActive: boolean;
  weInstalled: boolean;
  isLiveWallpaper: boolean;
  activePackage: string | null;
  activeLabel: string | null;
}

export type FocusMode = 'pomodoro' | 'countdown' | 'stopwatch' | 'micro5';

export type AmbientParticlePreset = 'none' | 'snow' | 'sakura' | 'rain' | 'sunmotes' | 'stars';

export type BuiltinAmbientSoundId = 'none' | 'auto' | 'rain' | 'ocean' | 'stream' | 'forest' | 'campfire' | 'night';

export type AmbientSoundId = BuiltinAmbientSoundId | string;

export type FocusHudPosition = 'center' | 'bottom-left' | 'top-left';

export interface FocusScreenSettings {
  sceneId: string;
  particleOverride: 'auto' | AmbientParticlePreset;
  ambientSound: AmbientSoundId;
  ambientVolume: number;
  overlayDim: number;
  hudPosition: FocusHudPosition;
  showClock: boolean;
  showCountdown: boolean;
  showTopic: boolean;
  showMotto: boolean;
  autoEnterImmersive: boolean;
}

export interface AllowedAppItem {
  packageName: string;
  appName: string;
}

export interface AppSettings {
  id: 'singleton';
  schemaVersion: number;
  theme: ThemeMode;
  accentColor: AccentPreset;
  wallpaper: GlobalWallpaperSettings;
  enabledModules: BuiltinToggleableModuleId[];
  dashboard: DashboardSettings;
  focusScreen: FocusScreenSettings;
  defaultFocusMode: FocusMode;
  pomodoroFocusMin: number;
  pomodoroShortBreakMin: number;
  pomodoroLongBreakMin: number;
  customCountdownMin: number;
  dailyGoalMin: number;
  strictModeDefault: boolean;
  forceLockDefault: boolean;
  focusLockPinMode: 'custom' | 'random';
  focusLockPin: string;
  focusLockMotto: string;
  focusAllowedApps: AllowedAppItem[];
  leaveGraceSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  musicPlayer?: MusicPlayerSettings;
  updatedAt: number;
}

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

export interface Subject {
  id: string;
  name: string;
  color: string;
  icon: string;
  sortOrder: number;
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StudySubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface StudyTask {
  id: string;
  title: string;
  subjectId: string;
  dateKey: string;
  estimatedMinutes: number;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  completedAt?: number;
  repeatDaily?: boolean;
  note?: string;
  subtasks: StudySubtask[];
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface FocusSession {
  id: string;
  taskId?: string;
  taskTitleSnapshot: string;
  subjectId: string;
  dateKey: string;
  mode: FocusMode;
  targetDurationSec: number;
  effectiveDurationSec: number;
  startedAt: number;
  endedAt: number;
  pausedTotalSec: number;
  strictMode: boolean;
  forceLock: boolean;
  distractionCount: number;
  distractionTotalSec: number;
  status: 'completed' | 'abandoned';
  abandonReason?: string;
  createdAt: number;
}

export type CheckinMood = 'focused' | 'calm' | 'happy' | 'tired';

export interface CheckinRecord {
  dateKey: string;
  mood: CheckinMood;
  reflection: string;
  createdAt: number;
  updatedAt: number;
}

export interface NoteItem {
  id: string;
  title: string;
  folder: string;
  tags: string[];
  content: string;
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type MediaBlobKind = 'wallpaper-image' | 'wallpaper-video' | 'audio';

export interface MediaBlobRecord {
  id: string;
  kind: MediaBlobKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  thumbDataUrl?: string;
  originTag?: WallpaperOriginTag;
  createdAt: number;
}

export interface ActiveFocusState {
  id: 'active';
  sessionId: string;
  phase: 'focus' | 'break';
  mode: FocusMode;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  targetDurationSec: number;
  startedAt: number;
  segmentStartedAt: number | null;
  accumulatedMs: number;
  pausedTotalMs: number;
  pauseStartedAt: number | null;
  strictMode: boolean;
  forceLock: boolean;
  activeLockPin: string;
  activeLockPinMode: 'custom' | 'random';
  lockMotto: string;
  allowedApps: AllowedAppItem[];
  leaveGraceSec: number;
  distractionCount: number;
  distractionTotalMs: number;
  lastLeftAppAt: number | null;
  isRunning: boolean;
  completedRound: number;
}

export interface StorageStats {
  dataBytesEstimate: number;
  mediaBytes: number;
  nativeMediaBytes?: number;
  mediaCount: number;
  taskCount: number;
  noteCount: number;
  sessionCount: number;
  checkinCount: number;
}

export interface BackupPayload {
  app: 'study-workbench';
  schemaVersion: number;
  exportedAt: string;
  data: {
    settings: AppSettings;
    subjects: Subject[];
    tasks: StudyTask[];
    sessions: FocusSession[];
    checkins: CheckinRecord[];
    notes: NoteItem[];
  };
}
