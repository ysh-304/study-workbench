import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { canLaunchExternalMusicApp } from '../core/musicPlayer';
import { launchNativeApp } from '../native/focusGuardBridge';
import { musicBridge, type ExternalControlAction } from '../native/musicBridge';
import { isNativePlatform } from '../native/platform';
import type {
  AllowedAppItem,
  ExternalMusicStatus,
  InstalledMusicApp,
  LocalMusicPlaybackState,
  MusicFolderBinding,
  MusicPlayMode,
  MusicTrackItem,
} from '../types/models';
import type { ToastMessage } from './UiNavContext';
import type { useWebLocalAudioPlayer } from './useWebLocalAudioPlayer';

type WebAudioPlayer = ReturnType<typeof useWebLocalAudioPlayer>;

interface UseMusicPlayerActionsOptions {
  nativeSupported: boolean;
  showingExt: boolean;
  webPlayer: WebAudioPlayer;
  patchPlayMode: (mode: MusicPlayMode) => void;
  patchVolume: (volume: number) => void;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  importMediaFile: (file: File, kind: 'audio') => Promise<unknown>;
  deleteMediaBlob: (id: string) => Promise<void>;
  setLocalFolders: Dispatch<SetStateAction<MusicFolderBinding[]>>;
  setNativeTracks: Dispatch<SetStateAction<MusicTrackItem[]>>;
  setLocalLoading: Dispatch<SetStateAction<boolean>>;
  setNativeState: Dispatch<SetStateAction<LocalMusicPlaybackState>>;
  setExternalStatus: Dispatch<SetStateAction<ExternalMusicStatus>>;
  setInstalledMusicApps: Dispatch<SetStateAction<InstalledMusicApp[]>>;
  resolveWakeTargetPackage: () => string;
}

/** 封装双源音乐播放器的曲库管理、播控与锁机白名单守卫跳转动作 */
export function useMusicPlayerActions({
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
}: UseMusicPlayerActionsOptions) {
  const pickMusicFolder = useCallback(async () => {
    if (!nativeSupported) {
      pushToast('目录扫描仅在 Android 真机 APK 可用，请直接导入音频文件', 'info');
      return;
    }
    setLocalLoading(true);
    try {
      const res = await musicBridge.pickMusicFolder();
      if (res.cancelled) return;
      setLocalFolders(res.bindings);
      setNativeTracks(res.tracks);
      pushToast(`已扫描音乐目录，当前共 ${res.tracks.length} 首曲目`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '选择音乐目录失败', 'error');
    } finally {
      setLocalLoading(false);
    }
  }, [nativeSupported, pushToast, setLocalFolders, setLocalLoading, setNativeTracks]);

  const refreshMusicFolders = useCallback(async () => {
    if (!nativeSupported) return;
    setLocalLoading(true);
    try {
      const res = await musicBridge.refreshMusicFolders();
      setLocalFolders(res.bindings);
      setNativeTracks(res.tracks);
      pushToast(`已刷新曲库，共 ${res.tracks.length} 首`, 'success');
    } catch {
      pushToast('刷新曲库失败', 'error');
    } finally {
      setLocalLoading(false);
    }
  }, [nativeSupported, pushToast, setLocalFolders, setLocalLoading, setNativeTracks]);

  const removeMusicFolder = useCallback(
    async (folderId: string) => {
      if (!nativeSupported) return;
      setLocalLoading(true);
      try {
        const res = await musicBridge.removeMusicFolder(folderId);
        setLocalFolders(res.bindings);
        setNativeTracks(res.tracks);
        pushToast('已移除音乐目录绑定', 'info');
      } catch {
        pushToast('移除音乐目录失败', 'error');
      } finally {
        setLocalLoading(false);
      }
    },
    [nativeSupported, pushToast, setLocalFolders, setLocalLoading, setNativeTracks],
  );

  const importLocalAudio = useCallback(
    async (webFile?: File) => {
      if (nativeSupported) {
        try {
          const res = await musicBridge.importAudioFile();
          if (res.cancelled) return;
          setLocalFolders(res.bindings);
          setNativeTracks(res.tracks);
          if (res.item) pushToast(`已导入「${res.item.title}」`, 'success');
        } catch (err) {
          pushToast(err instanceof Error ? err.message : '导入音频失败', 'error');
        }
        return;
      }
      if (webFile) await importMediaFile(webFile, 'audio');
    },
    [importMediaFile, nativeSupported, pushToast, setLocalFolders, setNativeTracks],
  );

  const deleteLocalTrack = useCallback(
    async (track: MusicTrackItem) => {
      if (nativeSupported) {
        const res = await musicBridge.deleteImportedTrack(track.id);
        setLocalFolders(res.bindings);
        setNativeTracks(res.tracks);
        pushToast(`已删除「${track.title}」`, 'info');
        return;
      }
      await deleteMediaBlob(track.id);
    },
    [deleteMediaBlob, nativeSupported, pushToast, setLocalFolders, setNativeTracks],
  );

  const playLocalTrack = useCallback(
    async (trackId: string) => {
      if (nativeSupported) setNativeState(await musicBridge.playTrack(trackId));
      else webPlayer.playTrack(trackId);
    },
    [nativeSupported, setNativeState, webPlayer],
  );

  const toggleLocalPlayPause = useCallback(async () => {
    if (nativeSupported) setNativeState(await musicBridge.togglePlayPause());
    else webPlayer.togglePlayPause();
  }, [nativeSupported, setNativeState, webPlayer]);

  const skipLocalNext = useCallback(async () => {
    if (nativeSupported) setNativeState(await musicBridge.skipNext());
    else webPlayer.skipNext();
  }, [nativeSupported, setNativeState, webPlayer]);

  const skipLocalPrev = useCallback(async () => {
    if (nativeSupported) setNativeState(await musicBridge.skipPrev());
    else webPlayer.skipPrev();
  }, [nativeSupported, setNativeState, webPlayer]);

  const seekLocal = useCallback(
    async (positionMs: number) => {
      if (nativeSupported) setNativeState(await musicBridge.seekTo(positionMs));
      else webPlayer.seekTo(positionMs);
    },
    [nativeSupported, setNativeState, webPlayer],
  );

  const setLocalPlayMode = useCallback(
    async (mode: MusicPlayMode) => {
      patchPlayMode(mode);
      if (nativeSupported) setNativeState(await musicBridge.setPlayMode(mode));
      else webPlayer.setPlayMode(mode);
    },
    [nativeSupported, patchPlayMode, setNativeState, webPlayer],
  );

  const setLocalVolume = useCallback(
    async (volume: number) => {
      const safe = Math.max(0, Math.min(1, volume));
      patchVolume(safe);
      if (nativeSupported) setNativeState(await musicBridge.setLocalVolume(safe));
      else webPlayer.setVolume(safe);
    },
    [nativeSupported, patchVolume, setNativeState, webPlayer],
  );

  const refreshExternalStatus = useCallback(async () => {
    setExternalStatus(await musicBridge.getExternalStatus());
  }, [setExternalStatus]);

  const openExternalPermissionSettings = useCallback(async () => {
    const ok = await musicBridge.openNotificationListenerSettings();
    if (!ok) pushToast('当前环境不支持跳转通知使用权设置', 'info');
  }, [pushToast]);

  const selectExternalSession = useCallback(
    async (packageName: string) => {
      setExternalStatus(await musicBridge.selectExternalSession(packageName));
    },
    [setExternalStatus],
  );

  const controlExternal = useCallback(
    async (action: ExternalControlAction, positionMs?: number) => {
      setExternalStatus(await musicBridge.controlExternal(action, positionMs));
    },
    [setExternalStatus],
  );

  const setSystemMusicVolume = useCallback(
    async (volume: number) => {
      const actual = await musicBridge.setSystemMusicVolume(volume);
      setExternalStatus((prev) => ({ ...prev, systemVolume: actual }));
    },
    [setExternalStatus],
  );

  const refreshInstalledMusicApps = useCallback(async () => {
    if (!nativeSupported) return;
    const apps = await musicBridge.listInstalledMusicApps();
    setInstalledMusicApps(apps);
  }, [nativeSupported, setInstalledMusicApps]);

  const wakeAndPlayExternal = useCallback(
    async (isForceLockActive: boolean, allowedApps: AllowedAppItem[]) => {
      if (!nativeSupported) return;
      const targetPkg = resolveWakeTargetPackage();
      const allowColdLaunchFallback =
        Boolean(targetPkg) && canLaunchExternalMusicApp(targetPkg, isForceLockActive, allowedApps);
      const next = await musicBridge.wakeAndPlayExternal(targetPkg, allowColdLaunchFallback);
      setExternalStatus(next);
    },
    [nativeSupported, resolveWakeTargetPackage, setExternalStatus],
  );

  const toggleActivePlayPause = useCallback(async () => {
    if (showingExt) await controlExternal('toggle');
    else await toggleLocalPlayPause();
  }, [controlExternal, showingExt, toggleLocalPlayPause]);

  const skipActiveNext = useCallback(async () => {
    if (showingExt) await controlExternal('next');
    else await skipLocalNext();
  }, [controlExternal, showingExt, skipLocalNext]);

  const skipActivePrev = useCallback(async () => {
    if (showingExt) await controlExternal('prev');
    else await skipLocalPrev();
  }, [controlExternal, showingExt, skipLocalPrev]);

  const openExternalAppGuarded = useCallback(
    async (
      packageName: string,
      appName: string,
      isForceLockActive: boolean,
      allowedApps: AllowedAppItem[],
    ) => {
      if (!canLaunchExternalMusicApp(packageName, isForceLockActive, allowedApps)) {
        pushToast(`强制锁机中，「${appName}」未在允许应用白名单内`, 'error');
        return;
      }
      if (isNativePlatform()) {
        const ok = await launchNativeApp(packageName);
        if (!ok) pushToast(`未能打开「${appName}」`, 'error');
      } else {
        pushToast(`网页预览：已模拟跳转「${appName}」`, 'info');
      }
    },
    [pushToast],
  );

  return {
    pickMusicFolder,
    refreshMusicFolders,
    removeMusicFolder,
    importLocalAudio,
    deleteLocalTrack,
    playLocalTrack,
    toggleLocalPlayPause,
    skipLocalNext,
    skipLocalPrev,
    seekLocal,
    setLocalPlayMode,
    setLocalVolume,
    refreshExternalStatus,
    openExternalPermissionSettings,
    selectExternalSession,
    controlExternal,
    setSystemMusicVolume,
    refreshInstalledMusicApps,
    wakeAndPlayExternal,
    toggleActivePlayPause,
    skipActiveNext,
    skipActivePrev,
    openExternalAppGuarded,
  };
}
