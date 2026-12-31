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
import { playCompletionChime, triggerHaptic } from '../core/ambientAudio';
import { dbClearActiveFocus, dbSaveActiveFocus } from '../db/database';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';
import { useFocusGuardLifecycle } from '../hooks/useFocusGuardLifecycle';
import type { ActiveFocusState, FocusMode, FocusSession } from '../types/models';
import { getLocalDateKey } from '../utils/dateStats';
import {
  checkFocusGuardPermissions,
  openFocusAccessibilitySettings,
  openFocusAppDetailsSettings,
  openFocusBatteryOptimizationSettings,
  openFocusOverlaySettings,
  openFocusUsageAccessSettings,
  pauseNativeFocusGuard,
  requestFocusNotificationPermission,
  resumeNativeFocusGuard,
  startNativeFocusGuard,
  stopNativeFocusGuard,
  type FocusGuardPermissions,
} from '../native/focusGuardBridge';
import {
  computeMonotonicRemainingSec,
  generateRandomPin,
  normalizeLockMotto,
} from '../utils/focusGuard';
import { useStudyData, useThemeSettings, useToastActions, useUiNav } from './WorkbenchContext';

export interface StartFocusOptions {
  mode: FocusMode;
  durationMinutes: number;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  strictMode: boolean;
  forceLock: boolean;
}

interface FocusClockContextValue {
  elapsedSec: number;
  displaySec: number;
  progress: number;
}

interface FocusStateContextValue {
  active: ActiveFocusState | null;
  perms: FocusGuardPermissions;
  webLockOverlayOpen: boolean;
  isForceLockActive: boolean;
  refreshPermissions: () => Promise<FocusGuardPermissions>;
  startFocus: (options: StartFocusOptions) => Promise<{ ok: boolean; needPinSetup?: boolean; message?: string }>;
  pauseFocus: () => Promise<void>;
  resumeFocus: () => Promise<void>;
  finishFocus: (status: 'completed' | 'abandoned', abandonReason?: string) => Promise<FocusSession | null>;
  simulateWebLockOverlay: () => void;
  dismissWebLockOverlay: () => void;
  requestNotification: () => Promise<boolean>;
  requestOverlay: () => Promise<boolean>;
  requestUsageAccess: () => Promise<boolean>;
  requestBatteryUnrestricted: () => Promise<boolean>;
  requestAccessibility: () => Promise<boolean>;
  openAppDetails: () => Promise<boolean>;
}

const FocusStateContext = createContext<FocusStateContextValue | null>(null);
const FocusClockContext = createContext<FocusClockContextValue>({
  elapsedSec: 0,
  displaySec: 0,
  progress: 0,
});

function computeElapsedMs(state: ActiveFocusState | null, nowMs: number): number {
  if (!state) return 0;
  if (state.isRunning && state.segmentStartedAt !== null) {
    return state.accumulatedMs + Math.max(0, nowMs - state.segmentStartedAt);
  }
  return state.accumulatedMs;
}

export function FocusProvider({ children }: { children: ReactNode }) {
  const { ready, initialActiveFocus, recordSession } = useStudyData();
  const { settings, updateSettings } = useThemeSettings();
  const { pushToast } = useToastActions();
  const { setIsImmersive } = useUiNav();

  const [active, setActive] = useState<ActiveFocusState | null>(null);
  const [clockState, setClockState] = useState<FocusClockContextValue>({
    elapsedSec: 0,
    displaySec: 0,
    progress: 0,
  });
  const [webLockOverlayOpen, setWebLockOverlayOpen] = useState(false);
  const [perms, setPerms] = useState<FocusGuardPermissions>({
    notificationGranted: false,
    overlayGranted: false,
    usageStatsGranted: false,
    batteryUnrestricted: true,
    accessibilityGranted: false,
    isXiaomiDevice: false,
  });

  const hydratedRef = useRef(false);
  const finishingRef = useRef(false);
  const activeRef = useRef<ActiveFocusState | null>(null);
  activeRef.current = active;

  const refreshPermissions = useCallback(async () => {
    const next = await checkFocusGuardPermissions();
    setPerms(next);
    return next;
  }, []);

  useEffect(() => {
    void refreshPermissions();
  }, [refreshPermissions]);

  useEffect(() => {
    if (!ready || hydratedRef.current) return;
    hydratedRef.current = true;
    if (initialActiveFocus) {
      setActive(initialActiveFocus);
      const elapsedMs = computeElapsedMs(initialActiveFocus, Date.now());
      const displaySec = computeMonotonicRemainingSec(
        initialActiveFocus.targetDurationSec,
        elapsedMs,
        null,
      );
      const progress =
        initialActiveFocus.targetDurationSec > 0
          ? Math.min(1, elapsedMs / (initialActiveFocus.targetDurationSec * 1000))
          : 0;
      setClockState({ elapsedSec: Math.floor(elapsedMs / 1000), displaySec, progress });
    }
  }, [initialActiveFocus, ready]);

  const patchActive = useCallback((updater: (prev: ActiveFocusState) => ActiveFocusState) => {
    setActive((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void dbSaveActiveFocus(next);
      return next;
    });
  }, []);

  const finishFocus = useCallback(
    async (status: 'completed' | 'abandoned', abandonReason?: string): Promise<FocusSession | null> => {
      const current = activeRef.current;
      if (!current || finishingRef.current) return null;
      finishingRef.current = true;
      try {
        const now = Date.now();
        const elapsedMs = computeElapsedMs(current, now);
        const effectiveSec = Math.max(
          0,
          current.targetDurationSec > 0 && status === 'completed'
            ? current.targetDurationSec
            : Math.round(elapsedMs / 1000),
        );
        const pausedMs =
          current.pausedTotalMs +
          (current.pauseStartedAt ? Math.max(0, now - current.pauseStartedAt) : 0);

        const session: FocusSession = {
          id: current.sessionId,
          taskId: current.taskId,
          taskTitleSnapshot: current.taskTitle,
          subjectId: current.subjectId,
          dateKey: getLocalDateKey(new Date(now)),
          mode: current.mode,
          targetDurationSec: current.targetDurationSec,
          effectiveDurationSec: effectiveSec,
          startedAt: current.startedAt,
          endedAt: now,
          pausedTotalSec: Math.round(pausedMs / 1000),
          strictMode: current.strictMode,
          forceLock: current.forceLock,
          distractionCount: current.distractionCount,
          distractionTotalSec: Math.round(current.distractionTotalMs / 1000),
          status,
          abandonReason,
          createdAt: now,
        };

        await stopNativeFocusGuard();
        await dbClearActiveFocus();
        setActive(null);
        setWebLockOverlayOpen(false);
        setIsImmersive(false);
        setClockState({ elapsedSec: 0, displaySec: 0, progress: 0 });

        if (effectiveSec >= 5 || status === 'completed') {
          await recordSession(session);
        }
        if (settings.soundEnabled) {
          playCompletionChime(current.phase);
        }
        triggerHaptic(settings.vibrateEnabled, status === 'completed' ? [80, 50, 120] : 80);
        pushToast(
          status === 'completed'
            ? `专注完成：${current.taskTitle}`
            : `已结束本次专注：${Math.max(1, Math.round(effectiveSec / 60))} 分钟`,
          status === 'completed' ? 'success' : 'info',
        );
        return session;
      } finally {
        finishingRef.current = false;
      }
    },
    [pushToast, recordSession, setIsImmersive, settings.soundEnabled, settings.vibrateEnabled],
  );

  const handleTickNow = useCallback(
    (nowMs: number, nativeRemainingMs: number | null) => {
      const current = activeRef.current;
      if (!current || !current.isRunning) return;
      const elapsedMs = computeElapsedMs(current, nowMs);
      const displaySec = computeMonotonicRemainingSec(
        current.targetDurationSec,
        elapsedMs,
        nativeRemainingMs,
      );
      const progress =
        current.targetDurationSec > 0
          ? Math.min(1, Math.max(0, 1 - displaySec / current.targetDurationSec))
          : 0;
      setClockState({
        elapsedSec: Math.floor(elapsedMs / 1000),
        displaySec,
        progress,
      });
      if (current.targetDurationSec > 0 && displaySec <= 0) {
        void finishFocus('completed');
      }
    },
    [finishFocus],
  );

  useFocusGuardLifecycle({
    active,
    onTickNow: handleTickNow,
    onPatchActive: patchActive,
    onUnlockedEarlyByPin: useCallback(() => {
      void finishFocus('abandoned', '锁屏密码提前解除');
    }, [finishFocus]),
    onShowDistractionNotice: useCallback(
      (sec: number) => {
        pushToast(`检测到切屏 ${sec} 秒，已记入分心统计`, 'error');
        triggerHaptic(settings.vibrateEnabled, [100, 60, 100]);
      },
      [pushToast, settings.vibrateEnabled],
    ),
  });

  const startFocus = useCallback(
    async (options: StartFocusOptions) => {
      const isTimed = options.mode !== 'stopwatch';
      const effectiveForceLock = Boolean(isTimed && options.forceLock);
      const pinMode = settings.focusLockPinMode;

      let activePin = '';
      if (effectiveForceLock) {
        if (pinMode === 'random') {
          activePin = generateRandomPin(6);
        } else {
          if (!/^\d{4,6}$/.test(settings.focusLockPin)) {
            return {
              ok: false,
              needPinSetup: true,
              message: '请先设置 4 至 6 位专注锁屏密码',
            };
          }
          activePin = settings.focusLockPin;
        }
      }

      const now = Date.now();
      const targetSec =
        options.mode === 'stopwatch'
          ? 0
          : options.mode === 'micro5'
            ? 5 * 60
            : Math.max(1, Math.min(240, Math.round(options.durationMinutes))) * 60;
      const motto = normalizeLockMotto(settings.focusLockMotto, DEFAULT_LOCK_MOTTO, 60);

      const nextState: ActiveFocusState = {
        id: 'active',
        sessionId: `sess-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        phase: 'focus',
        mode: options.mode,
        taskId: options.taskId,
        taskTitle: options.taskTitle.trim() || '自由专注',
        subjectId: options.subjectId || 'other',
        targetDurationSec: targetSec,
        startedAt: now,
        segmentStartedAt: now,
        accumulatedMs: 0,
        pausedTotalMs: 0,
        pauseStartedAt: null,
        strictMode: options.strictMode || effectiveForceLock,
        forceLock: effectiveForceLock,
        activeLockPin: activePin,
        activeLockPinMode: pinMode,
        lockMotto: motto,
        allowedApps: [...settings.focusAllowedApps],
        leaveGraceSec: settings.leaveGraceSec,
        distractionCount: 0,
        distractionTotalMs: 0,
        lastLeftAppAt: null,
        isRunning: true,
        completedRound: 0,
      };

      await dbSaveActiveFocus(nextState);
      setActive(nextState);
      setClockState({
        elapsedSec: 0,
        displaySec: targetSec,
        progress: 0,
      });

      if (nextState.strictMode || nextState.forceLock) {
        await startNativeFocusGuard({
          sessionId: nextState.sessionId,
          taskTitle: nextState.taskTitle,
          startedAtMs: now,
          endAtMs: targetSec > 0 ? now + targetSec * 1000 : now + 24 * 3600_000,
          strictMode: nextState.strictMode,
          forceLock: nextState.forceLock,
          leaveGraceSec: nextState.leaveGraceSec,
          lockPin: nextState.activeLockPin,
          pinMode: nextState.activeLockPinMode,
          lockMotto: nextState.lockMotto,
          allowedPackages: nextState.allowedApps.map((a) => a.packageName),
          allowedAppNames: nextState.allowedApps.map((a) => a.appName),
          soundEnabled: settings.soundEnabled,
          vibrateEnabled: settings.vibrateEnabled,
        });
      }

      if (settings.focusScreen.autoEnterImmersive) {
        setIsImmersive(true);
      }
      await updateSettings({
        strictModeDefault: options.strictMode,
        forceLockDefault: options.forceLock,
        defaultFocusMode: options.mode,
      });
      triggerHaptic(settings.vibrateEnabled, 50);
      pushToast(
        effectiveForceLock
          ? pinMode === 'random'
            ? `已开启强制锁机，随机口令：${activePin}`
            : '已开启强制锁机专注'
          : '已开始专注计时',
        'success',
      );
      return { ok: true };
    },
    [pushToast, setIsImmersive, settings, updateSettings],
  );

  const pauseFocus = useCallback(async () => {
    const current = activeRef.current;
    if (!current || !current.isRunning) return;
    const now = Date.now();
    const next: ActiveFocusState = {
      ...current,
      isRunning: false,
      accumulatedMs: computeElapsedMs(current, now),
      segmentStartedAt: null,
      pauseStartedAt: now,
      lastLeftAppAt: null,
    };
    await pauseNativeFocusGuard();
    await dbSaveActiveFocus(next);
    setActive(next);
    setWebLockOverlayOpen(false);
    pushToast('专注已暂停', 'info');
  }, [pushToast]);

  const resumeFocus = useCallback(async () => {
    const current = activeRef.current;
    if (!current || current.isRunning) return;
    const now = Date.now();
    const addedPause = current.pauseStartedAt ? Math.max(0, now - current.pauseStartedAt) : 0;
    const next: ActiveFocusState = {
      ...current,
      isRunning: true,
      segmentStartedAt: now,
      pausedTotalMs: current.pausedTotalMs + addedPause,
      pauseStartedAt: null,
    };
    const remainMs =
      next.targetDurationSec > 0
        ? Math.max(1000, next.targetDurationSec * 1000 - next.accumulatedMs)
        : 24 * 3600_000;
    await resumeNativeFocusGuard(now + remainMs);
    await dbSaveActiveFocus(next);
    setActive(next);
    pushToast('继续专注', 'info');
  }, [pushToast]);

  const value = useMemo<FocusStateContextValue>(
    () => ({
      active,
      perms,
      webLockOverlayOpen,
      isForceLockActive: Boolean(active?.forceLock && active.isRunning),
      refreshPermissions,
      startFocus,
      pauseFocus,
      resumeFocus,
      finishFocus,
      simulateWebLockOverlay: () => {
        if (!activeRef.current?.forceLock) return;
        setWebLockOverlayOpen(true);
      },
      dismissWebLockOverlay: () => setWebLockOverlayOpen(false),
      requestNotification: async () => {
        const ok = await requestFocusNotificationPermission();
        await refreshPermissions();
        return ok;
      },
      requestOverlay: async () => {
        const ok = await openFocusOverlaySettings();
        await refreshPermissions();
        return ok;
      },
      requestUsageAccess: async () => {
        const ok = await openFocusUsageAccessSettings();
        await refreshPermissions();
        return ok;
      },
      requestBatteryUnrestricted: async () => {
        const ok = await openFocusBatteryOptimizationSettings();
        await refreshPermissions();
        return ok;
      },
      requestAccessibility: async () => {
        const ok = await openFocusAccessibilitySettings();
        await refreshPermissions();
        return ok;
      },
      openAppDetails: openFocusAppDetailsSettings,
    }),
    [
      active,
      finishFocus,
      pauseFocus,
      perms,
      refreshPermissions,
      resumeFocus,
      startFocus,
      webLockOverlayOpen,
    ],
  );

  return (
    <FocusStateContext.Provider value={value}>
      <FocusClockContext.Provider value={clockState}>{children}</FocusClockContext.Provider>
    </FocusStateContext.Provider>
  );
}

export function useFocusState() {
  const ctx = useContext(FocusStateContext);
  if (!ctx) throw new Error('useFocusState 必须在 FocusProvider 内使用');
  return ctx;
}

export function useFocusClock() {
  return useContext(FocusClockContext);
}
