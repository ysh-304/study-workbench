import type {
  AllowedAppItem,
  MusicPlayMode,
  MusicPlayerSettings,
  MusicSourceMode,
  MusicWindowMode,
  MusicWindowPosition,
} from '../types/models';

export const DEFAULT_MUSIC_PLAYER_SETTINGS: MusicPlayerSettings = {
  windowMode: 'hidden',
  sourceMode: 'local',
  playMode: 'order',
  localVolume: 0.8,
  windowPos: null,
  preferredExternalPackage: '',
  preferredExternalAppName: '',
  onlineLyricsEnabled: true,
  showLyrics: true,
};

export function normalizeMusicPlayerSettings(
  raw?: Partial<MusicPlayerSettings> | null,
): MusicPlayerSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MUSIC_PLAYER_SETTINGS };
  }
  const windowMode: MusicWindowMode =
    raw.windowMode === 'mini' || raw.windowMode === 'expanded' ? raw.windowMode : 'hidden';
  const sourceMode: MusicSourceMode = raw.sourceMode === 'external' ? 'external' : 'local';
  const playMode: MusicPlayMode =
    raw.playMode === 'single' || raw.playMode === 'shuffle' ? raw.playMode : 'order';
  const rawVol = typeof raw.localVolume === 'number' && Number.isFinite(raw.localVolume)
    ? raw.localVolume
    : DEFAULT_MUSIC_PLAYER_SETTINGS.localVolume;
  const localVolume = Math.max(0, Math.min(1, rawVol));

  let windowPos: MusicWindowPosition | null = null;
  if (
    raw.windowPos &&
    typeof raw.windowPos.x === 'number' &&
    typeof raw.windowPos.y === 'number' &&
    Number.isFinite(raw.windowPos.x) &&
    Number.isFinite(raw.windowPos.y)
  ) {
    windowPos = { x: Math.round(raw.windowPos.x), y: Math.round(raw.windowPos.y) };
  }

  const preferredExternalPackage =
    typeof raw.preferredExternalPackage === 'string' ? raw.preferredExternalPackage.trim() : '';
  const preferredExternalAppName =
    typeof raw.preferredExternalAppName === 'string' ? raw.preferredExternalAppName.trim() : '';
  const onlineLyricsEnabled =
    typeof raw.onlineLyricsEnabled === 'boolean' ? raw.onlineLyricsEnabled : true;
  const showLyrics = typeof raw.showLyrics === 'boolean' ? raw.showLyrics : true;

  return {
    windowMode,
    sourceMode,
    playMode,
    localVolume,
    windowPos,
    preferredExternalPackage,
    preferredExternalAppName,
    onlineLyricsEnabled,
    showLyrics,
  };
}

export function formatMusicTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function computeNextTrackIndex(
  currentIndex: number,
  size: number,
  playMode: MusicPlayMode,
  direction: 1 | -1,
  autoAdvance: boolean,
  randomPick = 0,
): number {
  if (size <= 0) return -1;
  if (size === 1) return 0;
  if (autoAdvance && playMode === 'single') {
    return Math.max(0, Math.min(size - 1, currentIndex));
  }
  if (playMode === 'shuffle') {
    const pick = ((Math.floor(randomPick) % size) + size) % size;
    return pick === currentIndex ? (pick + 1) % size : pick;
  }
  const base = currentIndex < 0 ? 0 : currentIndex;
  return (((base + direction) % size) + size) % size;
}

export function clampFloatingPosition(
  pos: MusicWindowPosition,
  viewport: { width: number; height: number },
  panel: { width: number; height: number },
  margin = 12,
): MusicWindowPosition {
  const maxX = Math.max(margin, viewport.width - panel.width - margin);
  const maxY = Math.max(margin, viewport.height - panel.height - margin);
  return {
    x: Math.round(Math.max(margin, Math.min(pos.x, maxX))),
    y: Math.round(Math.max(margin, Math.min(pos.y, maxY))),
  };
}

/** 强制锁机期间「打开外部音乐 App」严格受 focusAllowedApps 白名单约束 */
export function canLaunchExternalMusicApp(
  packageName: string,
  isForceLockActive: boolean,
  allowedApps: AllowedAppItem[],
): boolean {
  if (!packageName) return false;
  if (!isForceLockActive) return true;
  return allowedApps.some((item) => item.packageName === packageName);
}

export function parseWebAudioTitleArtist(rawName: string): { artist: string; title: string } {
  const base = rawName.replace(/\.[^.]+$/, '').trim();
  if (!base) return { artist: '', title: '未知曲目' };
  const sep = base.indexOf(' - ');
  if (sep > 0 && sep + 3 < base.length) {
    const artist = base.slice(0, sep).trim();
    const title = base.slice(sep + 3).trim();
    if (artist && title) return { artist, title };
  }
  return { artist: '', title: base };
}

export function nextPlayMode(current: MusicPlayMode): MusicPlayMode {
  if (current === 'order') return 'single';
  if (current === 'single') return 'shuffle';
  return 'order';
}

export function getPlayModeLabel(mode: MusicPlayMode): string {
  if (mode === 'single') return '单曲循环';
  if (mode === 'shuffle') return '随机播放';
  return '顺序循环';
}
