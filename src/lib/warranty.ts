import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  format,
  isValid,
  parseISO,
  set,
  subDays,
} from 'date-fns';
import type { Product, Reminder } from '@/lib/db';

export type WarrantyStatus = 'active' | 'expiring' | 'expired' | 'claimed' | 'extended';

export const STATUS_LABEL: Record<WarrantyStatus, string> = {
  active: 'Covered',
  expiring: 'Expiring soon',
  expired: 'Expired',
  claimed: 'Claimed',
  extended: 'Extended',
};

/** Parse yyyy-MM-dd as a local date (new Date('yyyy-MM-dd') is UTC and shifts a day west of GMT). */
export function parseDay(day: string): Date {
  return parseISO(day);
}

export const toDay = (d: Date) => format(d, 'yyyy-MM-dd');

export function calcExpiry(purchaseDate: string, months: number): string {
  const d = parseDay(purchaseDate);
  return isValid(d) ? toDay(addMonths(d, months)) : '';
}

export function daysLeft(expiryDate: string, now = new Date()): number {
  return differenceInCalendarDays(parseDay(expiryDate), now);
}

export function getStatus(p: Pick<Product, 'status' | 'expiryDate'>, soonDays = 30, now = new Date()): WarrantyStatus {
  if (p.status === 'claimed') return 'claimed';
  const left = daysLeft(p.expiryDate, now);
  if (left < 0) return 'expired';
  if (left <= soonDays) return 'expiring';
  return p.status === 'extended' ? 'extended' : 'active';
}

export function coverageUsed(p: Pick<Product, 'purchaseDate' | 'expiryDate'>, now = new Date()): number {
  const total = differenceInCalendarDays(parseDay(p.expiryDate), parseDay(p.purchaseDate));
  if (total <= 0) return 1;
  const used = differenceInCalendarDays(now, parseDay(p.purchaseDate));
  return Math.min(1, Math.max(0, used / total));
}

export function describeLeft(expiryDate: string, now = new Date()): string {
  const left = daysLeft(expiryDate, now);
  if (left < 0) return `Ended ${formatSpan(-left)} ago`;
  if (left === 0) return 'Ends today';
  if (left === 1) return 'Ends tomorrow';
  return `${formatSpan(left)} left`;
}

function formatSpan(days: number): string {
  if (days < 45) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const years = days / 365;
  return `${years < 2 ? years.toFixed(1).replace('.0', '') : Math.round(years)} year${years >= 1.05 ? 's' : ''}`;
}

export function formatDuration(months: number): string {
  if (months % 12 === 0) return `${months / 12} year${months === 12 ? '' : 's'}`;
  return `${months} month${months === 1 ? '' : 's'}`;
}

function reminderStart(r: Reminder, expiryDate: string): Date {
  const day = r.date ? parseDay(r.date) : subDays(parseDay(expiryDate), r.daysBefore);
  const [h, m] = (r.time ?? '09:00').split(':').map(Number);
  return set(day, { hours: h || 0, minutes: m || 0, seconds: 0, milliseconds: 0 });
}

/** End of the expiry day; reminders never fire after it. */
const expiryEnd = (expiryDate: string) => set(parseDay(expiryDate), { hours: 23, minutes: 59, seconds: 59 });

/** Latest occurrence at or before `now` that hasn't fired yet, or null. */
export function dueOccurrence(r: Reminder, expiryDate: string, now = new Date()): Date | null {
  if (!r.enabled) return null;
  const start = reminderStart(r, expiryDate);
  if (now < start || now > expiryEnd(expiryDate)) return null;
  let occ = start;
  if (r.repeatEveryDays && r.repeatEveryDays > 0) {
    const steps = Math.floor(differenceInCalendarDays(now, start) / r.repeatEveryDays);
    occ = addDays(start, steps * r.repeatEveryDays);
    if (occ > now) occ = addDays(occ, -r.repeatEveryDays);
  }
  if (r.lastFiredAt && new Date(r.lastFiredAt) >= occ) return null;
  return occ;
}

/** Next occurrence strictly after `now`, or null when none remain before expiry. */
export function nextOccurrence(r: Reminder, expiryDate: string, now = new Date()): Date | null {
  if (!r.enabled) return null;
  const start = reminderStart(r, expiryDate);
  const end = expiryEnd(expiryDate);
  let occ = start;
  if (occ <= now && r.repeatEveryDays && r.repeatEveryDays > 0) {
    const steps = Math.floor(differenceInCalendarDays(now, start) / r.repeatEveryDays) + 1;
    occ = addDays(start, steps * r.repeatEveryDays);
    while (occ <= now) occ = addDays(occ, r.repeatEveryDays);
  }
  return occ > now && occ <= end ? occ : null;
}

/** "7 days before expiry", "On Dec 1, 2026", plus repeat. Without the time of day. */
export function describeReminderWhen(r: Reminder): string {
  const when = r.date
    ? `On ${format(parseDay(r.date), 'MMM d, yyyy')}`
    : r.daysBefore === 0
      ? 'On expiry day'
      : `${r.daysBefore} day${r.daysBefore === 1 ? '' : 's'} before expiry`;
  return r.repeatEveryDays ? `${when}, then every ${r.repeatEveryDays} day${r.repeatEveryDays === 1 ? '' : 's'}` : when;
}

export function describeReminder(r: Reminder): string {
  const when = r.date
    ? `On ${format(parseDay(r.date), 'MMM d, yyyy')}`
    : r.daysBefore === 0
      ? 'On expiry day'
      : `${r.daysBefore} day${r.daysBefore === 1 ? '' : 's'} before`;
  const repeat = r.repeatEveryDays ? `, then every ${r.repeatEveryDays} day${r.repeatEveryDays === 1 ? '' : 's'}` : '';
  return `${when} at ${r.time ?? '09:00'}${repeat}`;
}

/** Possible duplicate: same invoice number, or same name + purchase date + price. */
export function findDuplicate(candidate: Partial<Product>, existing: Product[]): Product | undefined {
  const norm = (s?: string) => (s ?? '').trim().toLowerCase();
  return existing.find((p) => {
    if (p.id && p.id === candidate.id) return false;
    if (norm(candidate.invoiceNumber) && norm(p.invoiceNumber) === norm(candidate.invoiceNumber)) return true;
    return (
      norm(p.name) === norm(candidate.name) &&
      p.purchaseDate === candidate.purchaseDate &&
      Number(p.price) === Number(candidate.price)
    );
  });
}

/** "today", "tomorrow", "in 3 months", "2 days ago". */
export function relativeDay(day: string, now = new Date()): string {
  const left = daysLeft(day, now);
  if (left === 0) return 'today';
  if (left === 1) return 'tomorrow';
  if (left === -1) return 'yesterday';
  return left > 0 ? `in ${formatSpan(left)}` : `${formatSpan(-left)} ago`;
}
