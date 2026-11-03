'use client';

import { format } from 'date-fns';
import { useSyncExternalStore } from 'react';
import { db, getSettings, type AppSettings, type Product, type Reminder } from '@/lib/db';
import { describeExpiry, dueExpiryAlerts } from '@/lib/item-rules';
import { SECTIONS, soonDaysFor } from '@/lib/items';
import { describeLeft, dueOccurrence, getStatus, parseDay } from '@/lib/warranty';

interface DueItem {
  product: Product;
  reminder: Reminder;
  at: Date;
}

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied';
  return Notification.requestPermission();
}

async function showNotification(title: string, body: string, url: string) {
  const options: NotificationOptions = { body, icon: '/icon.svg', badge: '/icon.svg', tag: url, data: { url } };
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (reg) return reg.showNotification(title, options);
  const n = new Notification(title, options);
  n.onclick = () => {
    window.focus();
    location.assign(url);
  };
}

export async function sendTestNotification() {
  await showNotification('LifeShelf notifications are on', 'You will be told here before warranties end and before medicines or groceries expire.', '/reminders');
}


function collectDue(products: Product[], now: Date): DueItem[] {
  const out: DueItem[] = [];
  for (const product of products) {
    if (product.status === 'claimed') continue;
    for (const reminder of product.reminders) {
      const at = dueOccurrence(reminder, product.expiryDate, now);
      if (at) out.push({ product, reminder, at });
    }
  }
  return out;
}

async function markFired(items: DueItem[], now: Date) {
  const stamp = now.toISOString();
  await db.transaction('rw', db.products, async () => {
    for (const { product, reminder } of items) {
      await db.products
        .where('id')
        .equals(product.id!)
        .modify((p) => {
          p.reminders = p.reminders.map((r) => (r.id === reminder.id ? { ...r, lastFiredAt: stamp } : r));
        });
    }
  });
}

let running = false;

/** Fires any reminders that came due. Runs while the app is open; a Web Lock keeps tabs from double-sending. */
export async function runReminderCheck(now = new Date()) {
  if (running) return;
  running = true;
  try {
    if (navigator.locks) await navigator.locks.request('mw-reminders', { ifAvailable: true }, (lock) => lock && checkDue(now));
    else await checkDue(now);
  } finally {
    running = false;
  }
}

async function checkDue(now: Date) {
  const settings = await getSettings();
  const products = await db.products.toArray();
  const canShow = !!settings.browserNotificationsEnabled && notificationsSupported() && Notification.permission === 'granted';

  if (canShow && settings.expiryAlerts !== false) await notifyExpiries(settings, now);

  const browserDue = collectDue(products, now);
  if (browserDue.length) {
    // Only stamp as fired when shown, so turning notifications on later still delivers pending ones.
    if (canShow) {
      for (const { product } of browserDue) {
        const status = getStatus(product, settings.expiringSoonDays);
        await showNotification(
          status === 'expired' ? `${product.name} warranty has ended` : `${product.name} warranty ends soon`,
          `${describeLeft(product.expiryDate, now)}, expires ${format(parseDay(product.expiryDate), 'MMM d, yyyy')}`,
          `/purchases/view?id=${product.id}`,
        ).catch(() => undefined);
      }
      await markFired(browserDue, now);
    }
  }

}

/** One grouped notification per section and kind, e.g. "2 medicines have expired". Each item alerts once per stage. */
async function notifyExpiries(settings: AppSettings, now: Date) {
  const items = await db.items.where('status').equals('active').toArray();
  const alerts = dueExpiryAlerts(items, { medicine: soonDaysFor(settings, 'medicine'), grocery: soonDaysFor(settings, 'grocery') }, now);
  if (!alerts.length) return;
  for (const section of ['medicine', 'grocery'] as const) {
    for (const kind of ['expired', 'soon'] as const) {
      const group = alerts.filter((a) => a.item.section === section && a.kind === kind).map((a) => a.item);
      if (!group.length) continue;
      const cfg = SECTIONS[section];
      const what = group.length === 1 ? group[0].name : `${group.length} ${cfg.nounPlural}`;
      const title = kind === 'expired' ? `${what} ${group.length === 1 ? 'has' : 'have'} expired` : `${what} ${group.length === 1 ? 'expires' : 'expire'} soon`;
      const body =
        kind === 'expired'
          ? `Check and dispose of ${group.length === 1 ? 'it' : 'them'} safely: ${group.map((i) => i.name).join(', ')}`
          : group.map((i) => `${i.name}: ${describeExpiry(i.expiryDate, now).toLowerCase()}`).join('\n');
      await showNotification(title, body, `${cfg.path}?filter=${kind === 'expired' ? 'expired' : 'expiring'}`).catch(() => undefined);
    }
  }
  const stamp = now.toISOString();
  await db.transaction('rw', db.items, async () => {
    for (const { item, kind } of alerts) {
      await db.items.update(item.id!, kind === 'expired' ? { notifiedExpiredAt: stamp, notifiedSoonAt: item.notifiedSoonAt ?? stamp } : { notifiedSoonAt: stamp });
    }
  });
}

const permListeners = new Set<() => void>();
const readPermission = (): NotificationPermission | 'unsupported' =>
  notificationsSupported() ? Notification.permission : 'unsupported';

/** Current notification permission; updates after a request made through `askPermission`. */
export function usePermission() {
  return useSyncExternalStore(
    (l) => (permListeners.add(l), () => permListeners.delete(l)),
    readPermission,
    () => 'default' as const,
  );
}

export async function askPermission() {
  const p = await requestNotificationPermission();
  permListeners.forEach((l) => l());
  return p;
}
