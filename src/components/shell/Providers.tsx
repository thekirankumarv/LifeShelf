'use client';

import { useEffect, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, initDB } from '@/lib/db';
import { runReminderCheck } from '@/lib/notify';
import { syncPendingUploads } from '@/lib/documents';
import { useAuth } from '@/lib/google/auth';
import { runAutoBackup } from '@/lib/backup/autobackup';
import { ConfirmHost, Toaster } from '@/components/ui/overlay';
import AddPurchaseDialog from '@/components/warranties/AddPurchaseDialog';
import AccountSwitchDialog from '@/components/shell/AccountSwitchDialog';
import ItemDialog from '@/components/items/ItemDialog';
import { openAddPurchase } from '@/lib/hooks';
import '@/lib/install';

const THEME_KEY = 'mw.theme';

/** Installed apps resume instead of reloading, so pick up a new deploy on return. Skipped while a dialog is open. */
async function reloadIfUpdated() {
  if (process.env.NODE_ENV !== 'production' || document.querySelector('[role="dialog"]')) return;
  const live = await fetch('/version.json', { cache: 'no-store' })
    .then((r) => r.json())
    .catch(() => null);
  if (live?.build && live.build !== process.env.NEXT_PUBLIC_BUILD_ID) location.reload();
}

export default function Providers({ children }: { children: ReactNode }) {
  // Raw query: undefined until loaded, so the saved theme isn't overwritten by the default.
  const theme = useLiveQuery(() => db.settings.get(1).then((s) => s?.theme ?? 'system'));
  const { hasToken } = useAuth();

  useEffect(() => {
    // Ask once data exists: browsers may otherwise clear LifeShelf's storage when space runs low.
    void initDB()
      .then(async () => (await db.products.count()) + (await db.items.count()) > 0 && !(await navigator.storage?.persisted?.()) && navigator.storage?.persist?.())
      .catch(() => undefined);
    // App icon shortcuts: /?add=scan or /?add=manual
    const add = new URLSearchParams(location.search).get('add');
    if (add === 'scan' || add === 'manual') {
      openAddPurchase(add);
      history.replaceState(null, '', location.pathname);
    }
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    const check = () => void runReminderCheck();
    // Uploads first, so the backup records the Drive ids of freshly uploaded files.
    const sync = () => void syncPendingUploads().finally(() => runAutoBackup());
    // Leaving the app is the last chance to back up recent edits.
    const onVisible = () =>
      document.visibilityState === 'visible' ? (check(), sync(), void reloadIfUpdated()) : void runAutoBackup();
    check();
    sync();
    const timer = setInterval(check, 60_000);
    const backupTimer = setInterval(() => void runAutoBackup(), 30_000);
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      clearInterval(backupTimer);
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (hasToken) void syncPendingUploads().finally(() => runAutoBackup());
  }, [hasToken]);

  useEffect(() => {
    if (!theme) return;
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      // Browser/OS chrome (status bar in the installed app) follows the app theme, not just the OS.
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
        m.removeAttribute('media');
        m.setAttribute('content', dark ? '#09090b' : '#f4f3ef');
      });
    };
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  return (
    <>
      {children}
      <AddPurchaseDialog />
      <AccountSwitchDialog />
      <ItemDialog />
      <ConfirmHost />
      <Toaster />
    </>
  );
}
