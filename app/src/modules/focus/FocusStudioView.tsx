import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { BUILTIN_AMBIENT_SOUNDS } from '../../core/scenes';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { useFocusClock, useFocusState } from '../../context/FocusContext';
import {
  useStudyData,
  useThemeSettings,
  useToastActions,
  useUiNav,
} from '../../context/WorkbenchContext';
import { launchNativeApp } from '../../native/focusGuardBridge';
import { isNativePlatform } from '../../native/platform';
import type { FocusMode } from '../../types/models';
import { getLocalDateKey } from '../../utils/dateStats';
import { EditableCardGrid } from '../../components/common/EditableCardGrid';
import { PinLockModal } from '../../components/common/PinLockModal';
import { AllowedAppsModal } from './AllowedAppsModal';
import { FocusGuardPanel } from './FocusGuardPanel';
import { FocusImmersiveView } from './FocusImmersiveView';
import { FocusTimerPanel } from './FocusTimerPanel';
import { ImmersiveDeskClock } from './ImmersiveDeskClock';
import { LockMottoModal } from './LockMottoModal';
import { FocusMusicCard } from './music/FocusMusicCard';
import { WebLockOverlay } from './WebLockOverlay';

const SceneAudioDrawer = lazy(() =>
  import('./SceneAudioDrawer').then((m) => ({ default: m.SceneAudioDrawer })),
);

const WallpaperStudioModal = lazy(() =>
  import('../settings/WallpaperStudioModal').then((m) => ({ default: m.WallpaperStudioModal })),
);

const GLASS_CARD_CLASS = 'wb-card rounded-3xl';

export function FocusStudioView() {
  const { settings, updateSettings } = useThemeSettings();
  const { subjects, tasks } = useStudyData();
  const { isImmersive, setIsImmersive, pendingFocusTaskId, clearPendingFocusTask } = useUiNav();
  const { pushToast } = useToastActions();

  const {
    active,
    perms,
    webLockOverlayOpen,
    startFocus,
    pauseFocus,
    resumeFocus,
    finishFocus,
    simulateWebLockOverlay,
    dismissWebLockOverlay,
    requestNotification,
    requestOverlay,
    requestUsageAccess,
    requestBatteryUnrestricted,
    requestAccessibility,
  } = useFocusState();
  const { displaySec, progress } = useFocusClock();

  const [mode, setMode] = useState<FocusMode>(settings.defaultFocusMode);
  const [durationMin, setDurationMin] = useState<number>(settings.pomodoroFocusMin);
  const [taskId, setTaskId] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 'other');
  const [customTitle, setCustomTitle] = useState('');
  const [strictMode, setStrictMode] = useState(settings.strictModeDefault);
  const [forceLock, setForceLock] = useState(settings.forceLockDefault);

  const [sceneDrawerOpen, setSceneDrawerOpen] = useState(false);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [mottoModalOpen, setMottoModalOpen] = useState(false);
  const [appsModalOpen, setAppsModalOpen] = useState(false);
  const [deskClockOpen, setDeskClockOpen] = useState(false);
  const [pinModal, setPinModal] = useState<{
    open: boolean;
    mode: 'setup' | 'verify';
    actionLabel: string;
    pendingAction?: 'start' | 'pause' | 'finish' | 'abandon';
  }>({ open: false, mode: 'setup', actionLabel: '' });

  const todayKey = getLocalDateKey();
  const todayPendingTasks = useMemo(
    () => tasks.filter((t) => !t.completed && (t.dateKey === todayKey || t.repeatDaily)),
    [tasks, todayKey],
  );

  useEffect(() => {
    if (!pendingFocusTaskId) return;
    const found = tasks.find((t) => t.id === pendingFocusTaskId);
    if (found) {
      setTaskId(found.id);
      setSubjectId(found.subjectId);
      setDurationMin(found.estimatedMinutes || 25);
    }
    clearPendingFocusTask();
  }, [clearPendingFocusTask, pendingFocusTaskId, tasks]);

  useEffect(() => {
    if (!active) setDeskClockOpen(false);
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        isImmersive &&
        !sceneDrawerOpen &&
        !wallpaperModalOpen &&
        !mottoModalOpen &&
        !appsModalOpen &&
        !pinModal.open
      ) {
        setIsImmersive(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    appsModalOpen,
    isImmersive,
    mottoModalOpen,
    pinModal.open,
    sceneDrawerOpen,
    setIsImmersive,
    wallpaperModalOpen,
  ]);

  const fs = settings.focusScreen;
  const soundLabel =
    fs.ambientSound === 'none'
      ? '静音'
      : fs.ambientSound === 'auto'
        ? '场景默认'
        : BUILTIN_AMBIENT_SOUNDS.find((s) => s.id === fs.ambientSound)?.label ?? '自定义音频';
  const lockMotto = settings.focusLockMotto || DEFAULT_LOCK_MOTTO;

  const handleLaunchAllowedApp = async (packageName: string, appName: string) => {
    if (isNativePlatform()) {
      const ok = await launchNativeApp(packageName);
      if (!ok) pushToast(`未能打开「${appName}」`, 'error');
    } else {
      pushToast(`网页预览：已模拟放行并拉起「${appName}」`, 'info');
    }
  };

  const handleStart = async () => {
    const selectedTask = tasks.find((t) => t.id === taskId);
    const res = await startFocus({
      mode,
      durationMinutes: mode === 'micro5' ? 5 : durationMin,
      taskId: selectedTask?.id,
      taskTitle: selectedTask?.title || customTitle.trim() || '自由专注',
      subjectId: selectedTask?.subjectId || subjectId,
      strictMode,
      forceLock: mode !== 'stopwatch' && forceLock,
    });
    if (!res.ok && res.needPinSetup) {
      setPinModal({
        open: true,
        mode: 'setup',
        actionLabel: '设置密码并启动',
        pendingAction: 'start',
      });
    }
  };

  const requestGuardedAction = (action: 'pause' | 'finish' | 'abandon', label: string) => {
    if (!active) return;
    if (active.forceLock && active.isRunning) {
      setPinModal({ open: true, mode: 'verify', actionLabel: label, pendingAction: action });
      return;
    }
    if (action === 'pause') void pauseFocus();
    if (action === 'finish') void finishFocus('completed');
    if (action === 'abandon') void finishFocus('abandoned', '主动结束');
  };

  const handlePinSuccess = async (pin: string) => {
    const action = pinModal.pendingAction;
    setPinModal((prev) => ({ ...prev, open: false }));
    if (pinModal.mode === 'setup') {
      await updateSettings({ focusLockPin: pin, focusLockPinMode: 'custom' });
      pushToast('锁屏密码已设置', 'success');
      if (action === 'start') {
        const selectedTask = tasks.find((t) => t.id === taskId);
        await startFocus({
          mode,
          durationMinutes: mode === 'micro5' ? 5 : durationMin,
          taskId: selectedTask?.id,
          taskTitle: selectedTask?.title || customTitle.trim() || '自由专注',
          subjectId: selectedTask?.subjectId || subjectId,
          strictMode,
          forceLock: mode !== 'stopwatch' && forceLock,
        });
      }
      return;
    }
    if (action === 'pause') await pauseFocus();
    if (action === 'finish') await finishFocus('completed');
    if (action === 'abandon') await finishFocus('abandoned', '密码提前结束');
  };

  const handlePauseOrResume = () => {
    if (!active) return;
    if (active.isRunning) requestGuardedAction('pause', '暂停计时');
    else void resumeFocus();
  };

  return (
    <>
      {isImmersive ? (
        <FocusImmersiveView
          glassCardClass={GLASS_CARD_CLASS}
          focusScreen={fs}
          soundLabel={soundLabel}
          active={active}
          displaySec={displaySec}
          progress={progress}
          mode={mode}
          durationMin={durationMin}
          customTitle={customTitle}
          lockMotto={lockMotto}
          allowedApps={active?.allowedApps ?? settings.focusAllowedApps}
          onOpenSceneDrawer={() => setSceneDrawerOpen(true)}
          onOpenDeskClock={() => setDeskClockOpen(true)}
          onExitImmersive={() => setIsImmersive(false)}
          onStart={() => void handleStart()}
          onPauseOrResume={handlePauseOrResume}
          onFinish={() => requestGuardedAction('finish', '提前结算')}
          onLaunchAllowedApp={(pkg, name) => void handleLaunchAllowedApp(pkg, name)}
        />
      ) : (
        <EditableCardGrid
          pageId="focus"
          items={[
            {
              id: 'focus:timer',
              title: '专注计时器',
              render: () => (
                <FocusTimerPanel
                  glassCardClass={GLASS_CARD_CLASS}
                  active={active}
                  displaySec={displaySec}
                  progress={progress}
                  mode={mode}
                  durationMin={durationMin}
                  taskId={taskId}
                  subjectId={subjectId}
                  customTitle={customTitle}
                  soundLabel={soundLabel}
                  tasks={tasks}
                  todayPendingTasks={todayPendingTasks}
                  subjects={subjects}
                  pomodoroFocusMin={settings.pomodoroFocusMin}
                  customCountdownMin={settings.customCountdownMin}
                  onSelectMode={(nextMode, suggestedMin) => {
                    setMode(nextMode);
                    if (suggestedMin !== undefined) setDurationMin(suggestedMin);
                  }}
                  onDurationChange={setDurationMin}
                  onTaskChange={(nextId, nextSubjectId) => {
                    setTaskId(nextId);
                    if (nextSubjectId) setSubjectId(nextSubjectId);
                  }}
                  onSubjectChange={setSubjectId}
                  onCustomTitleChange={setCustomTitle}
                  onOpenSceneDrawer={() => setSceneDrawerOpen(true)}
                  onEnterImmersive={() => setIsImmersive(true)}
                  onStart={() => void handleStart()}
                  onPauseOrResume={handlePauseOrResume}
                  onFinish={() => requestGuardedAction('finish', '提前结算')}
                  onOpenDeskClock={() => setDeskClockOpen(true)}
                  onSimulateWebLock={simulateWebLockOverlay}
                />
              ),
            },
            {
              id: 'focus:music',
              title: '学习背景音乐',
              render: () => (
                <FocusMusicCard
                  glassCardClass={GLASS_CARD_CLASS}
                  variant="panel"
                  isForceLockActive={Boolean(active?.forceLock)}
                  allowedApps={active?.allowedApps ?? settings.focusAllowedApps}
                />
              ),
            },
            {
              id: 'focus:guard',
              title: '专注守护与锁机',
              render: () => (
                <FocusGuardPanel
                  glassCardClass={GLASS_CARD_CLASS}
                  active={active}
                  mode={mode}
                  settings={settings}
                  strictMode={strictMode}
                  forceLock={forceLock}
                  lockMotto={lockMotto}
                  perms={perms}
                  onToggleStrictMode={(checked) => {
                    setStrictMode(checked);
                    void updateSettings({ strictModeDefault: checked });
                  }}
                  onSelectGraceSec={(sec) => void updateSettings({ leaveGraceSec: sec })}
                  onToggleForceLock={(checked) => {
                    setForceLock(checked);
                    void updateSettings({ forceLockDefault: checked });
                  }}
                  onTogglePinMode={() =>
                    void updateSettings({
                      focusLockPinMode: settings.focusLockPinMode === 'random' ? 'custom' : 'random',
                    })
                  }
                  onOpenPinSetup={() =>
                    setPinModal({ open: true, mode: 'setup', actionLabel: '设置密码' })
                  }
                  onOpenMottoModal={() => setMottoModalOpen(true)}
                  onOpenAppsModal={() => setAppsModalOpen(true)}
                  onRequestNotification={requestNotification}
                  onRequestOverlay={requestOverlay}
                  onRequestUsageAccess={requestUsageAccess}
                  onRequestBatteryUnrestricted={requestBatteryUnrestricted}
                  onRequestAccessibility={requestAccessibility}
                />
              ),
            },
          ]}
        />
      )}

      {sceneDrawerOpen && (
        <Suspense fallback={null}>
          <SceneAudioDrawer
            open={sceneDrawerOpen}
            onClose={() => setSceneDrawerOpen(false)}
            onOpenGlobalWallpaper={() => {
              setSceneDrawerOpen(false);
              setWallpaperModalOpen(true);
            }}
          />
        </Suspense>
      )}
      {wallpaperModalOpen && (
        <Suspense fallback={null}>
          <WallpaperStudioModal
            open={wallpaperModalOpen}
            onClose={() => setWallpaperModalOpen(false)}
          />
        </Suspense>
      )}
      <LockMottoModal
        open={mottoModalOpen}
        value={lockMotto}
        onClose={() => setMottoModalOpen(false)}
        onSave={(motto) => updateSettings({ focusLockMotto: motto })}
      />
      <AllowedAppsModal
        open={appsModalOpen}
        selected={settings.focusAllowedApps}
        usageStatsGranted={perms.usageStatsGranted}
        accessibilityGranted={perms.accessibilityGranted}
        onRequestUsageAccess={requestUsageAccess}
        onClose={() => setAppsModalOpen(false)}
        onSave={(apps) => updateSettings({ focusAllowedApps: apps })}
      />
      <PinLockModal
        open={pinModal.open}
        mode={pinModal.mode}
        expectedPin={active?.activeLockPin}
        pinMode={active?.activeLockPinMode}
        lockMotto={active?.lockMotto}
        actionLabel={pinModal.actionLabel}
        cooldownKey={active?.sessionId ?? 'focus_pin'}
        onClose={() => setPinModal((prev) => ({ ...prev, open: false }))}
        onSuccess={(pin) => void handlePinSuccess(pin)}
      />
      <ImmersiveDeskClock
        open={deskClockOpen}
        active={active}
        displaySec={displaySec}
        progress={progress}
        fallbackMotto={lockMotto}
        onClose={() => setDeskClockOpen(false)}
        onTogglePause={handlePauseOrResume}
        onLaunchAllowedApp={(pkg, name) => void handleLaunchAllowedApp(pkg, name)}
      />
      <WebLockOverlay
        open={webLockOverlayOpen}
        active={active}
        displaySec={displaySec}
        onReturn={dismissWebLockOverlay}
        onUnlocked={() => void finishFocus('abandoned', '锁屏密码提前解除')}
        onLaunchAllowedApp={(pkg, name) => void handleLaunchAllowedApp(pkg, name)}
      />
    </>
  );
}
