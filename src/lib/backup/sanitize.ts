import type { AppSettings, Category, Claim, DocumentKind, Item, ItemImage, Product, ProductDocument, Reminder, StoredStatus, SyncState } from '@/lib/db';

/*
 * Backup files and Drive metadata are untrusted input: a file could be edited by hand or crafted to inject
 * links or scripts. Everything restored passes through here and keeps only well-formed fields.
 */

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '');
const optStr = (v: unknown, max = 2000) => str(v, max) || undefined;
const num = (v: unknown, min = 0, max = 1e12) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/;
const DRIVE_ID = /^[\w-]{10,200}$/;

const day = (v: unknown) => (DAY.test(str(v)) ? str(v) : '');
const optDay = (v: unknown) => day(v) || undefined;
const optIso = (v: unknown) => (ISO.test(str(v)) ? str(v) : undefined);
const driveId = (v: unknown) => (DRIVE_ID.test(str(v)) ? str(v) : '');

/** Only Google Drive pages may be opened from stored links. */
export function safeDriveLink(v: unknown): string | undefined {
  const s = str(v);
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && (u.hostname === 'drive.google.com' || u.hostname === 'docs.google.com') ? s : undefined;
  } catch {
    return undefined;
  }
}

const KINDS: readonly DocumentKind[] = ['invoice', 'bill', 'warranty_card', 'other'];
const SYNC: readonly SyncState[] = ['synced', 'pending', 'missing', 'error'];
const STATUS: readonly StoredStatus[] = ['active', 'expiring', 'expired', 'claimed', 'extended'];
const OUTCOMES = ['open', 'resolved', 'rejected'] as const;

function sanitizeDocument(v: unknown): ProductDocument | null {
  const d = obj(v);
  const id = str(d.id, 100) || crypto.randomUUID();
  const name = str(d.name, 300);
  if (!name) return null;
  const fileId = driveId(d.driveFileId);
  return {
    id,
    name,
    type: oneOf(d.type, KINDS, 'other'),
    driveFileId: fileId,
    mimeType: optStr(d.mimeType, 200),
    size: d.size === undefined ? undefined : num(d.size),
    addedAt: optIso(d.addedAt),
    syncState: fileId ? oneOf(d.syncState, SYNC, 'synced') : 'pending',
    webViewLink: safeDriveLink(d.webViewLink),
  };
}

function sanitizeReminder(v: unknown): Reminder {
  const r = obj(v);
  return {
    id: str(r.id, 100) || crypto.randomUUID(),
    daysBefore: Math.round(num(r.daysBefore, 0, 3650)),
    date: optDay(r.date),
    time: TIME.test(str(r.time)) ? str(r.time) : '09:00',
    enabled: r.enabled !== false,
    repeatEveryDays: r.repeatEveryDays ? Math.round(num(r.repeatEveryDays, 1, 365)) : undefined,
    lastFiredAt: optIso(r.lastFiredAt),
  };
}

function sanitizeClaim(v: unknown): Claim | null {
  const c = obj(v);
  const description = str(c.description, 5000);
  if (!description) return null;
  return {
    id: str(c.id, 100) || crypto.randomUUID(),
    date: day(c.date) || new Date().toISOString().slice(0, 10),
    reference: optStr(c.reference, 200),
    description,
    outcome: oneOf(c.outcome, OUTCOMES, 'open'),
  };
}

export function sanitizeProduct(v: unknown): Product | null {
  const p = obj(v);
  const name = str(p.name, 300);
  const purchaseDate = day(p.purchaseDate);
  if (!name || !purchaseDate) return null;
  const id = Math.round(num(p.id, 0, Number.MAX_SAFE_INTEGER));
  return {
    ...(id > 0 ? { id } : {}),
    name,
    brand: str(p.brand, 200),
    model: str(p.model, 200),
    purchaseDate,
    warrantyDurationMonths: Math.round(num(p.warrantyDurationMonths, 0, 600)),
    expiryDate: day(p.expiryDate) || purchaseDate,
    price: num(p.price, 0, 1e10),
    currency: 'INR',
    notes: str(p.notes, 10000),
    category: str(p.category, 100),
    sellerName: optStr(p.sellerName, 200),
    invoiceNumber: optStr(p.invoiceNumber, 200),
    driveFolderId: driveId(p.driveFolderId) || undefined,
    documents: arr(p.documents).map(sanitizeDocument).filter((d): d is ProductDocument => !!d),
    customerCareNumber: optStr(p.customerCareNumber, 100),
    serviceCenterDetails: optStr(p.serviceCenterDetails, 5000),
    claimInstructions: optStr(p.claimInstructions, 5000),
    warrantyTerms: optStr(p.warrantyTerms, 5000),
    reminders: arr(p.reminders).map(sanitizeReminder),
    status: oneOf(p.status, STATUS, 'active'),
    originalExpiryDate: optDay(p.originalExpiryDate),
    claims: arr(p.claims).map(sanitizeClaim).filter((c): c is Claim => !!c),
    createdAt: optIso(p.createdAt),
    updatedAt: optIso(p.updatedAt),
  };
}

function sanitizeItemImage(v: unknown): ItemImage | null {
  const i = obj(v);
  const name = str(i.name, 300);
  if (!name) return null;
  const fileId = driveId(i.driveFileId);
  const thumb = str(i.thumb, 200_000);
  return {
    id: str(i.id, 100) || crypto.randomUUID(),
    name,
    mimeType: optStr(i.mimeType, 200),
    driveFileId: fileId,
    syncState: fileId ? oneOf(i.syncState, SYNC, 'synced') : 'pending',
    // Only small JPEG thumbnails made by the app itself.
    thumb: /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(thumb) ? thumb : undefined,
    webViewLink: safeDriveLink(i.webViewLink),
  };
}

export function sanitizeItem(v: unknown): Item | null {
  const i = obj(v);
  const name = str(i.name, 300);
  const expiryDate = day(i.expiryDate);
  if (!name || !expiryDate) return null;
  const id = Math.round(num(i.id, 0, Number.MAX_SAFE_INTEGER));
  return {
    ...(id > 0 ? { id } : {}),
    section: oneOf(i.section, ['medicine', 'grocery', 'care'] as const, 'grocery'),
    name,
    brand: optStr(i.brand, 200),
    category: optStr(i.category, 100),
    purchaseDate: optDay(i.purchaseDate),
    manufactureDate: optDay(i.manufactureDate),
    expiryDate,
    quantity: num(i.quantity, 0, 1e6) || 1,
    unit: optStr(i.unit, 40),
    strength: optStr(i.strength, 100),
    batchNumber: optStr(i.batchNumber, 100),
    prescribedFor: optStr(i.prescribedFor, 200),
    dosage: optStr(i.dosage, 500),
    storage: optStr(i.storage, 100),
    openedDate: optDay(i.openedDate),
    useWithinMonths: Math.round(num(i.useWithinMonths, 0, 120)) || undefined,
    notes: optStr(i.notes, 5000),
    images: arr(i.images).map(sanitizeItemImage).filter((x): x is ItemImage => !!x).slice(0, 20),
    status: oneOf(i.status, ['active', 'disposed'] as const, 'active'),
    disposedAt: optIso(i.disposedAt),
    notifiedSoonAt: optIso(i.notifiedSoonAt),
    notifiedExpiredAt: optIso(i.notifiedExpiredAt),
    createdAt: optIso(i.createdAt),
    updatedAt: optIso(i.updatedAt),
  };
}

export function sanitizeCategory(v: unknown): Category | null {
  const c = obj(v);
  const name = str(c.name, 100).trim();
  if (!name) return null;
  const id = Math.round(num(c.id, 0, Number.MAX_SAFE_INTEGER));
  return { ...(id > 0 ? { id } : {}), name, isDefault: c.isDefault === true };
}

/** Restorable preferences only. Account ownership and the Drive connection always stay as they are on this device. */
export function sanitizeSettings(v: unknown): Partial<AppSettings> {
  const s = obj(v);
  const out: Partial<AppSettings> = {};
  if (typeof s.browserNotificationsEnabled === 'boolean') out.browserNotificationsEnabled = s.browserNotificationsEnabled;
  if (typeof s.autoBackup === 'boolean') out.autoBackup = s.autoBackup;
  if (Array.isArray(s.defaultReminderDays))
    out.defaultReminderDays = [...new Set(s.defaultReminderDays.map((d) => Math.round(num(d, 0, 3650))))].slice(0, 20);
  if (TIME.test(str(s.defaultReminderTime))) out.defaultReminderTime = str(s.defaultReminderTime);
  if (s.expiringSoonDays !== undefined) out.expiringSoonDays = Math.round(num(s.expiringSoonDays, 1, 365));
  if (s.medicineSoonDays !== undefined) out.medicineSoonDays = Math.round(num(s.medicineSoonDays, 1, 365));
  if (s.groceriesSoonDays !== undefined) out.groceriesSoonDays = Math.round(num(s.groceriesSoonDays, 1, 365));
  if (s.careSoonDays !== undefined) out.careSoonDays = Math.round(num(s.careSoonDays, 1, 365));
  if (typeof s.expiryAlerts === 'boolean') out.expiryAlerts = s.expiryAlerts;
  out.theme = oneOf(s.theme, ['system', 'light', 'dark'] as const, 'system');
  const folder = driveId(s.googleDriveFolderId);
  if (folder) {
    out.googleDriveFolderId = folder;
    out.googleDriveFolderName = optStr(s.googleDriveFolderName, 200);
  }
  return out;
}
