import { addMonths, differenceInCalendarDays, endOfMonth, format, parseISO } from 'date-fns';
import type { Item, ItemSection } from '@/lib/db';

export type ItemStatus = 'fresh' | 'expiring' | 'expired' | 'disposed';

export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  fresh: 'Good',
  expiring: 'Expiring soon',
  expired: 'Expired',
  disposed: 'Disposed',
};

/** Days until the expiry date; negative once expired. Expiry day itself counts as still usable. */
const daysToExpiry = (expiryDate: string, now = new Date()) => differenceInCalendarDays(parseISO(expiryDate), now);

export function itemStatus(item: Pick<Item, 'status' | 'expiryDate'>, soonDays: number, now = new Date()): ItemStatus {
  if (item.status === 'disposed') return 'disposed';
  const left = daysToExpiry(item.expiryDate, now);
  if (left < 0) return 'expired';
  if (left <= soonDays) return 'expiring';
  return 'fresh';
}

export function describeExpiry(expiryDate: string, now = new Date()): string {
  const left = daysToExpiry(expiryDate, now);
  if (left < -1) return `Expired ${-left} days ago`;
  if (left === -1) return 'Expired yesterday';
  if (left === 0) return 'Expires today';
  if (left === 1) return 'Expires tomorrow';
  if (left < 60) return `Expires in ${left} days`;
  if (left < 365) return `Expires in ${Math.round(left / 30.4)} months`;
  return `Expires in ${(left / 365).toFixed(1).replace('.0', '')} years`;
}

type ExpiryAlert = { item: Item; kind: 'soon' | 'expired' };

/** Alerts that haven't been shown yet: one when an item enters its "expiring soon" window, one when it expires. */
export function dueExpiryAlerts(items: Item[], soonDays: Record<ItemSection, number>, now = new Date()): ExpiryAlert[] {
  const out: ExpiryAlert[] = [];
  for (const item of items) {
    const status = itemStatus(item, soonDays[item.section], now);
    if (status === 'expired' && !item.notifiedExpiredAt) out.push({ item, kind: 'expired' });
    else if (status === 'expiring' && !item.notifiedSoonAt) out.push({ item, kind: 'soon' });
  }
  return out;
}

/** Problems with an item draft, keyed by field. */
export function itemErrors(d: { name: string; expiryDate: string; quantity: number; purchaseDate?: string; manufactureDate?: string }) {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = 'Enter the item name.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.expiryDate)) e.expiryDate = 'Enter the expiry date.';
  if (!(d.quantity > 0)) e.quantity = 'Enter a quantity above zero.';
  if (d.manufactureDate && d.expiryDate && d.manufactureDate > d.expiryDate) e.manufactureDate = 'Manufacturing date is after the expiry date.';
  if (d.manufactureDate && d.purchaseDate && d.manufactureDate > d.purchaseDate) e.purchaseDate = 'Purchase date is before the manufacturing date.';
  return e;
}

/** "Best before N months": good through the end of the month N months after manufacture (Jul 2025 + 36 → 31 Jul 2028). */
export const bestBeforeExpiry = (made: string, months: number) => format(endOfMonth(addMonths(parseISO(made), months)), 'yyyy-MM-dd');
