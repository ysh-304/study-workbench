import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type NativePlatformName = 'android' | 'ios' | 'web';

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function getNativePlatform(): NativePlatformName {
  const p = Capacitor.getPlatform();
  if (p === 'android' || p === 'ios') return p;
  return 'web';
}

export function isNativeAndroid(): boolean {
  return isNativePlatform() && getNativePlatform() === 'android';
}

/** 统一监听应用前后台切换（Web 端回退 document.visibilitychange），返回幂等取消函数 */
export function addAppActiveListener(onChange: (isActive: boolean) => void): () => void {
  if (!isNativePlatform()) {
    if (typeof document === 'undefined') return () => {};
    const onVisibility = () => onChange(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }

  let disposed = false;
  let removeNative: (() => Promise<void>) | null = null;
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (!disposed) onChange(isActive);
  })
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        removeNative = () => handle.remove();
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (removeNative) {
      void removeNative().catch(() => {});
      removeNative = null;
    }
  };
}

export function syncNativeStatusBar(params: {
  style: 'dark' | 'light';
  backgroundColor: string;
}): void {
  if (!isNativePlatform()) return;
  const capStyle = params.style === 'dark' ? Style.Dark : Style.Light;
  void StatusBar.setStyle({ style: capStyle }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: params.backgroundColor }).catch(() => {});
}
