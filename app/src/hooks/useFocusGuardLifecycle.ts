import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { ActiveFocusState } from '../types/models';
import {
  consumeNativeGuardStats,
  getNativeGuardRemainingMs,
  settleDistractionDuration,
} from '../utils/focusGuard';

interface UseFocusGuardLifecycleParams {
  active: ActiveFocusState | null;
  onTickNow: (nowMs: number, nativeRemainingMs: number | null) => void;
  onPatchActive: (updater: (prev: ActiveFocusState) => ActiveFocusState) => void;
  onUnlockedEarlyByPin: () => void;
  onShowDistractionNotice: (sec: number) => void;
}

export function useFocusGuardLifecycle({
  active,
  onTickNow,
  onPatchActive,
  onUnlockedEarlyByPin,
  onShowDistractionNotice,
}: UseFocusGuardLifecycleParams) {
  const activeRef = useRef<ActiveFocusState | null>(active);
  const nativeRemainRef = useRef<number | null>(null);
  activeRef.current = active;

  // 2Hz 时钟隔离驱动 + 原生单调时钟校准
  useEffect(() => {
    if (!active || !active.isRunning) {
      nativeRemainRef.current = null;
      return;
    }

    let tickCount = 0;
    const id = window.setInterval(() => {
      const current = activeRef.current;
      if (!current || !current.isRunning) return;
      const now = Date.now();
      tickCount++;
      if (Capacitor.isNativePlatform() && current.targetDurationSec > 0 && tickCount % 4 === 0) {
        void getNativeGuardRemainingMs(current.sessionId).then((remain) => {
          nativeRemainRef.current = remain;
        });
      }
      onTickNow(now, nativeRemainRef.current);
    }, 500);

    return () => window.clearInterval(id);
  }, [active?.sessionId, active?.isRunning, active?.targetDurationSec, onTickNow]);

  // 网页 visibilitychange + 原生 appStateChange 切屏监控
  useEffect(() => {
    if (!active) return;

    const handleLeave = () => {
      const cur = activeRef.current;
      if (!cur || !cur.isRunning || cur.phase !== 'focus') return;
      if (!cur.strictMode && !cur.forceLock) return;
      if (cur.lastLeftAppAt !== null) return;
      onPatchActive((prev) =>
        prev.lastLeftAppAt === null ? { ...prev, lastLeftAppAt: Date.now() } : prev,
      );
    };

    const handleReturn = async () => {
      const cur = activeRef.current;
      if (!cur) return;

      if (Capacitor.isNativePlatform()) {
        const stats = await consumeNativeGuardStats();
        if (stats && stats.sessionId === cur.sessionId) {
          if (typeof stats.remainingMs === 'number') {
            nativeRemainRef.current = stats.remainingMs;
          }
          if (stats.distractionCount > 0 || stats.distractionTotalMs > 0) {
            onPatchActive((prev) => ({
              ...prev,
              distractionCount: Math.max(prev.distractionCount, stats.distractionCount),
              distractionTotalMs: Math.max(prev.distractionTotalMs, stats.distractionTotalMs),
              lastLeftAppAt: null,
            }));
          }
          if (stats.unlockedEarlyByPin) {
            onUnlockedEarlyByPin();
            return;
          }
        }
      }

      const latest = activeRef.current;
      if (!latest || !latest.isRunning || latest.lastLeftAppAt === null) return;
      const settled = settleDistractionDuration({
        leftAtMs: latest.lastLeftAppAt,
        returnedAtMs: Date.now(),
        graceSec: latest.leaveGraceSec,
      });
      onPatchActive((prev) => ({
        ...prev,
        lastLeftAppAt: null,
        distractionCount: prev.distractionCount + (settled.counted ? 1 : 0),
        distractionTotalMs: prev.distractionTotalMs + settled.distractionMs,
      }));
      if (settled.counted) {
        onShowDistractionNotice(Math.max(1, Math.round(settled.awayMs / 1000)));
      }
    };

    const onVisibility = () => {
      if (document.hidden) handleLeave();
      else void handleReturn();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) handleLeave();
        else void handleReturn();
      }).then((h) => {
        listenerHandle = h;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (listenerHandle) void listenerHandle.remove();
    };
  }, [active?.sessionId, onPatchActive, onShowDistractionNotice, onUnlockedEarlyByPin]);
}
