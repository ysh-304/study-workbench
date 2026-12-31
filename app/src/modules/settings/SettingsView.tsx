import { lazy, Suspense, useEffect, useState } from 'react';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { useFocusState } from '../../context/FocusContext';
import {
  useStudyData,
  useThemeSettings,
  useToastActions,
  useWallpaperLibrary,
} from '../../context/WorkbenchContext';
import type { StorageStats } from '../../types/models';
import { downloadBackupJson, validateBackupPayload } from '../../utils/backup';
import { EditableCardGrid } from '../../components/common/EditableCardGrid';
import { PinLockModal } from '../../components/common/PinLockModal';
import type { AppUpdaterController } from '../../hooks/useAppUpdater';
import { AllowedAppsModal } from '../focus/AllowedAppsModal';
import { LockMottoModal } from '../focus/LockMottoModal';
import { CrashDiagnosticsModal } from './sections/CrashDiagnosticsModal';
import { DataBackupSection } from './sections/DataBackupSection';
import { FocusLockSettingsSection } from './sections/FocusLockSettingsSection';
import { ModuleOrderSection } from './sections/ModuleOrderSection';
import { ThemeWallpaperQuickSection } from './sections/ThemeWallpaperQuickSection';

const WallpaperStudioModal = lazy(() =>
  import('./WallpaperStudioModal').then((m) => ({ default: m.WallpaperStudioModal })),
);

const EMPTY_STORAGE_STATS: StorageStats = {
  dataBytesEstimate: 0,
  mediaBytes: 0,
  nativeMediaBytes: 0,
  mediaCount: 0,
  taskCount: 0,
  noteCount: 0,
  sessionCount: 0,
  checkinCount: 0,
};

export function SettingsView({ updater }: { updater: AppUpdaterController }) {
  const { settings, effectiveTheme, updateSettings } = useThemeSettings();
  const {
    nativeWallpapers,
    nativeStorageBytes,
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    selectGlobalWallpaper,
    deleteNativeWallpaper,
    deleteMediaBlob,
    ensureAllWebMediaLoaded,
  } = useWallpaperLibrary();
  const {
    subjects,
    tasks,
    sessions,
    checkins,
    notes,
    getRawSnapshot,
    restoreFromBackup,
    clearAllData,
    computeStorageStatsAsync,
  } = useStudyData();
  const { pushToast } = useToastActions();
  const { isForceLockActive, perms, requestUsageAccess } = useFocusState();

  const [pinOpen, setPinOpen] = useState(false);
  const [mottoOpen, setMottoOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [storageStats, setStorageStats] = useState<StorageStats>(EMPTY_STORAGE_STATS);

  useEffect(() => {
    void ensureAllWebMediaLoaded();
  }, [ensureAllWebMediaLoaded]);

  useEffect(() => {
    let alive = true;
    void computeStorageStatsAsync().then((s) => {
      if (alive) setStorageStats(s);
    });
    return () => {
      alive = false;
    };
  }, [
    checkins.length,
    computeStorageStatsAsync,
    mediaBlobs.length,
    nativeStorageBytes,
    nativeWallpapers.length,
    notes.length,
    sessions.length,
    subjects.length,
    tasks.length,
  ]);

  const handleImport = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const checked = validateBackupPayload(text, { isForceLockActive });
    if (!checked.ok) {
      pushToast(checked.error, 'error');
      return;
    }
    await restoreFromBackup(checked.payload);
  };

  return (
    <>
      <EditableCardGrid
        pageId="settings"
        items={[
          {
            id: 'settings:modules',
            title: '模块开关与排序',
            render: () => (
              <ModuleOrderSection
                enabledModules={settings.enabledModules}
                onChange={(enabledModules) => void updateSettings({ enabledModules })}
              />
            ),
          },
          {
            id: 'settings:theme',
            title: '主题与全局壁纸',
            render: () => (
              <ThemeWallpaperQuickSection
                theme={settings.theme}
                accentColor={settings.accentColor}
                effectiveTheme={effectiveTheme}
                wallpaper={settings.wallpaper}
                nativeWallpapers={nativeWallpapers}
                mediaBlobs={mediaBlobs}
                mediaUrlMap={mediaUrlMap}
                folderWallpapers={folderWallpapers}
                isForceLockActive={isForceLockActive}
                onChangeTheme={(theme) => void updateSettings({ theme })}
                onChangeAccent={(accentColor) => void updateSettings({ accentColor })}
                onSelectWallpaper={(source, id) =>
                  void selectGlobalWallpaper(source, id, { isForceLockActive })
                }
                onOpenStudio={() => setWallpaperOpen(true)}
              />
            ),
          },
          {
            id: 'settings:focus',
            title: '专注与锁机配置',
            render: () => (
              <FocusLockSettingsSection
                settings={settings}
                onUpdate={(patch) => void updateSettings(patch)}
                onOpenPin={() => setPinOpen(true)}
                onOpenMotto={() => setMottoOpen(true)}
                onOpenApps={() => setAppsOpen(true)}
              />
            ),
          },
          {
            id: 'settings:backup',
            title: '数据与备份',
            render: () => (
              <DataBackupSection
                updater={updater}
                storageStats={storageStats}
                nativeWallpapers={nativeWallpapers}
                mediaBlobs={mediaBlobs}
                isForceLockActive={isForceLockActive}
                onDeleteNativeWallpaper={(id) => void deleteNativeWallpaper(id)}
                onDeleteMediaBlob={(id) => void deleteMediaBlob(id)}
                onExportBackup={() => downloadBackupJson(getRawSnapshot())}
                onImportBackupFile={(file) => void handleImport(file)}
                onOpenDiagnostics={() => setDiagOpen(true)}
                onClearAllData={() => void clearAllData()}
              />
            ),
          },
        ]}
      />

      <PinLockModal
        open={pinOpen}
        mode="setup"
        onClose={() => setPinOpen(false)}
        onSuccess={(pin) => {
          setPinOpen(false);
          void updateSettings({ focusLockPin: pin, focusLockPinMode: 'custom' });
          pushToast('锁屏密码已更新', 'success');
        }}
      />
      <LockMottoModal
        open={mottoOpen}
        value={settings.focusLockMotto || DEFAULT_LOCK_MOTTO}
        onClose={() => setMottoOpen(false)}
        onSave={(motto) => updateSettings({ focusLockMotto: motto })}
      />
      <AllowedAppsModal
        open={appsOpen}
        selected={settings.focusAllowedApps}
        usageStatsGranted={perms.usageStatsGranted}
        accessibilityGranted={perms.accessibilityGranted}
        onRequestUsageAccess={requestUsageAccess}
        onClose={() => setAppsOpen(false)}
        onSave={(apps) => updateSettings({ focusAllowedApps: apps })}
      />
      {wallpaperOpen && (
        <Suspense fallback={null}>
          <WallpaperStudioModal open={wallpaperOpen} onClose={() => setWallpaperOpen(false)} />
        </Suspense>
      )}
      <CrashDiagnosticsModal open={diagOpen} onClose={() => setDiagOpen(false)} />
    </>
  );
}
