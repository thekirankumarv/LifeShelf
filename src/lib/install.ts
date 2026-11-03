'use client';

import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallState = {
  /** Running as an installed app (home screen / dock). */
  installed: boolean;
  /** Browser offered a native install prompt (Chrome, Edge, Samsung Internet, Android). */
  canPrompt: boolean;
  /** iPhone/iPad Safari: installing is manual via Share → Add to Home Screen. */
  ios: boolean;
};

// The browser fires beforeinstallprompt once, often before React mounts, so capture it at module load.
let deferred: BeforeInstallPromptEvent | null = null;
let state: InstallState = { installed: false, canPrompt: false, ios: false };
const listeners = new Set<() => void>();
const set = (next: Partial<InstallState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

if (typeof window !== 'undefined') {
  const standalone =
    matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  state = { installed: standalone, canPrompt: false, ios };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    set({ installed: true, canPrompt: false });
  });
}

const SERVER: InstallState = { installed: false, canPrompt: false, ios: false };

export function useInstall(): InstallState {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => SERVER,
  );
}

/** Shows the browser's install dialog. Resolves true when the user accepts. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  set({ canPrompt: false, installed: outcome === 'accepted' || state.installed });
  return outcome === 'accepted';
}
