import { registerPlugin } from '@capacitor/core';
import React from 'react';

import { canUseElectronDesktopIPC, invokeDesktop } from '@/lib/desktop';
import { getClientPlatform, isCapacitorApp } from '@/lib/platform';

interface KeepAwakePlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
}

const KeepAwake = registerPlugin<KeepAwakePlugin>('KeepAwake');

const owners = new Map<symbol, boolean>();
let nativeIdleTimerApplied: boolean | null = null;
let desktopHeld = false;
let browserSentinel: WakeLockSentinel | null = null;
let browserRequesting = false;
let browserAttempt = 0;
let visibilityListening = false;
let syncQueued = false;

const wantsAwake = (): boolean => {
  for (const active of owners.values()) {
    if (active) return true;
  }
  return false;
};

const usesNativeIdleTimer = (): boolean => (
  isCapacitorApp() && getClientPlatform() === 'ios'
);

const releaseBrowserWakeLock = (): void => {
  browserAttempt += 1;
  browserRequesting = false;
  const sentinel = browserSentinel;
  browserSentinel = null;
  if (sentinel) void sentinel.release().catch(() => undefined);
};

const requestBrowserWakeLock = (): void => {
  if (!wantsAwake() || browserRequesting) return;
  if (globalThis.document?.visibilityState !== 'visible') return;
  if (browserSentinel && !browserSentinel.released) return;
  const wakeLock = globalThis.navigator?.wakeLock;
  if (!wakeLock) return;
  browserRequesting = true;
  const attempt = ++browserAttempt;
  void wakeLock.request('screen').then((next) => {
    if (attempt !== browserAttempt || !wantsAwake()) void next.release().catch(() => undefined);
    else browserSentinel = next;
  }).catch(() => undefined).finally(() => {
    if (attempt === browserAttempt) browserRequesting = false;
  });
};

const handleVisibilityChange = (): void => {
  if (wantsAwake()) void requestBrowserWakeLock();
};

const syncBrowserWakeLock = (wanted: boolean): void => {
  const currentDocument = globalThis.document;
  if (wanted) {
    if (!currentDocument) return;
    if (!visibilityListening) {
      currentDocument.addEventListener('visibilitychange', handleVisibilityChange);
      visibilityListening = true;
    }
    void requestBrowserWakeLock();
    return;
  }
  if (visibilityListening) {
    currentDocument?.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityListening = false;
  }
  releaseBrowserWakeLock();
};

const syncDesktopWakeLock = (wanted: boolean): void => {
  if (wanted === desktopHeld) return;
  desktopHeld = wanted;
  void invokeDesktop('desktop_set_screen_wake_lock', { enabled: wanted }).catch(() => undefined);
};

const syncScreenWakeLock = (): void => {
  const wanted = wantsAwake();
  if (usesNativeIdleTimer()) {
    if (nativeIdleTimerApplied === wanted) return;
    nativeIdleTimerApplied = wanted;
    void KeepAwake.setEnabled({ enabled: wanted }).catch(() => undefined);
    return;
  }
  if (canUseElectronDesktopIPC()) {
    syncDesktopWakeLock(wanted);
    return;
  }
  syncBrowserWakeLock(wanted);
};

const queueScreenWakeLockSync = (): void => {
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => {
    syncQueued = false;
    syncScreenWakeLock();
  });
};

export const useScreenWakeLock = (active: boolean): void => {
  const ownerRef = React.useRef<symbol | null>(null);
  if (ownerRef.current === null) ownerRef.current = Symbol('screen-wake-lock');
  React.useEffect(() => {
    const owner = ownerRef.current!;
    owners.set(owner, active);
    queueScreenWakeLockSync();
    return () => {
      owners.delete(owner);
      queueScreenWakeLockSync();
    };
  }, [active]);
};
