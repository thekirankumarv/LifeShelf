'use client';

import { db, uid, type AppSettings, type Item, type ItemImage, type ItemSection } from '@/lib/db';
import { downloadDriveFile, removeHidden, trashVisible } from '@/lib/google/drive';
import { hasDriveAccess } from '@/lib/google/auth';
import { isImage, toJpeg } from '@/lib/files';
import { PackageOpen, Pill, Sparkles, type LucideIcon } from 'lucide-react';

interface SectionConfig {
  section: ItemSection;
  path: string;
  title: string;
  /** Name in the sidebar, and the shorter one for the phone tab bar. */
  navLabel: string;
  short: string;
  /** What one item is called in mixed lists, e.g. "Medicine, expires in 3 days". */
  kind: string;
  icon: LucideIcon;
  /** Tile colours on Home and in the add chooser. */
  tone: string;
  /** Lower-case noun for one item, used in sentences. */
  noun: string;
  nounPlural: string;
  addLabel: string;
  /** Add button on Home, where the section isn't obvious from the page. */
  homeAddLabel: string;
  addTitle: string;
  addHint: string;
  chooserBody: string;
  homeEmpty: string;
  brandLabel: string;
  categoryLabel: string;
  categories: string[];
  units: string[];
  /** Which optional field groups the form shows. */
  fields: { medical?: boolean; storage?: boolean };
  soonKey: 'medicineSoonDays' | 'groceriesSoonDays' | 'careSoonDays';
  defaultSoonDays: number;
  soonChoices: number[];
  expiredBanner: string;
  expiredAdvice: string;
  empty: string;
}

export const SECTIONS: Record<ItemSection, SectionConfig> = {
  medicine: {
    section: 'medicine',
    path: '/medicines',
    title: 'Medicines',
    navLabel: 'Medicines',
    short: 'Medicines',
    kind: 'Medicine',
    icon: Pill,
    tone: 'bg-claimed-soft text-claimed',
    noun: 'medicine',
    nounPlural: 'medicines',
    addLabel: 'Add medicine',
    homeAddLabel: 'Add medicine',
    addTitle: 'Add medicine',
    addHint: 'You will be told before it expires, and when it does.',
    chooserBody: 'Tablets, syrups, ointments. Get told before they expire.',
    homeEmpty: 'Add your medicines',
    brandLabel: 'Manufacturer',
    categoryLabel: 'Form',
    categories: ['Tablet', 'Capsule', 'Syrup', 'Drops', 'Ointment or cream', 'Inhaler', 'Injection', 'Powder', 'Other'],
    units: ['tablets', 'capsules', 'strips', 'bottles', 'ml', 'tubes', 'units'],
    fields: { medical: true },
    soonKey: 'medicineSoonDays',
    defaultSoonDays: 30,
    soonChoices: [7, 14, 30, 60, 90],
    expiredBanner: 'Don’t use expired medicine. Dispose of it safely, then mark it as disposed.',
    expiredAdvice: 'Do not use. Dispose of it safely, for example at a pharmacy take-back point.',
    empty: 'Add the medicines in your cabinet to know which are still safe to use.',
  },
  grocery: {
    section: 'grocery',
    path: '/groceries',
    title: 'Groceries & Household',
    navLabel: 'Groceries',
    short: 'Groceries',
    kind: 'Grocery',
    icon: PackageOpen,
    tone: 'bg-covered-soft text-covered',
    noun: 'item',
    nounPlural: 'items',
    addLabel: 'Add item',
    homeAddLabel: 'Add grocery',
    addTitle: 'Add grocery or household item',
    addHint: 'Track it so it gets used before it goes off.',
    chooserBody: 'Food, drinks, cleaning supplies. Use them while they are good.',
    homeEmpty: 'Add groceries and supplies',
    brandLabel: 'Brand',
    categoryLabel: 'Category',
    categories: ['Dairy & eggs', 'Fruits & vegetables', 'Bakery', 'Grains & pulses', 'Snacks', 'Beverages', 'Spices & condiments', 'Frozen', 'Meat & seafood', 'Cleaning', 'Other'],
    units: ['pcs', 'packs', 'kg', 'g', 'L', 'ml', 'bottles', 'boxes'],
    fields: { storage: true },
    soonKey: 'groceriesSoonDays',
    defaultSoonDays: 3,
    soonChoices: [1, 2, 3, 5, 7, 14, 30],
    expiredBanner: 'Check them, throw out what has gone off, and mark them as disposed.',
    expiredAdvice: 'Check it before use and throw it out if it has gone off.',
    empty: 'Add groceries and household supplies to use them before they expire.',
  },
  care: {
    section: 'care',
    path: '/personal-care',
    title: 'Personal care',
    navLabel: 'Personal care',
    short: 'Care',
    kind: 'Personal care',
    icon: Sparkles,
    tone: 'bg-care-soft text-care',
    noun: 'product',
    nounPlural: 'products',
    addLabel: 'Add product',
    homeAddLabel: 'Add skincare',
    addTitle: 'Add personal care product',
    addHint: 'You will be told before it expires, so you can replace it in time.',
    chooserBody: 'Skincare, perfume, shampoo, makeup. Know when they have gone off.',
    homeEmpty: 'Add skincare and toiletries',
    brandLabel: 'Brand',
    categoryLabel: 'Type',
    categories: ['Skincare', 'Haircare', 'Fragrance', 'Makeup', 'Oral care', 'Bath & body', 'Shaving', 'Sun care', 'Other'],
    units: ['bottles', 'tubes', 'jars', 'pcs', 'ml', 'g'],
    fields: {},
    soonKey: 'careSoonDays',
    defaultSoonDays: 30,
    soonChoices: [7, 14, 30, 60, 90],
    expiredBanner: 'Old cosmetics can irritate skin. Replace them, then mark them as disposed.',
    expiredAdvice: 'Past its best. Stop using it on skin, hair or eyes and replace it.',
    empty: 'Add skincare, perfumes and toiletries to know when they have gone off.',
  },
};

export const SECTION_LIST = Object.values(SECTIONS);

/** "1 bottle", "15 tablets", "200 g". */
export const PACK_UNITS = ['ml', 'L', 'g', 'kg', 'mg'];

export const packLabel = (i: { packSize?: number; packUnit?: string }) => (i.packSize ? `${i.packSize} ${i.packUnit ?? ''}`.trim() : undefined);

export function quantityLabel(quantity: number, unit?: string) {
  if (!unit) return String(quantity);
  const singular = quantity === 1 && /[^s]s$/.test(unit) ? unit.replace(/(x)es$|s$/, '$1') : unit;
  return `${quantity} ${singular}`;
}

export const STORAGE_PLACES = ['Pantry', 'Fridge', 'Freezer', 'Bathroom', 'Other'];

export const soonDaysFor = (settings: AppSettings, section: ItemSection) =>
  settings[SECTIONS[section].soonKey] ?? SECTIONS[section].defaultSoonDays;

export const soonDaysBySection = (settings: AppSettings) =>
  Object.fromEntries(SECTION_LIST.map((c) => [c.section, soonDaysFor(settings, c.section)])) as Record<ItemSection, number>;

export async function saveItem(fields: Omit<Item, 'id' | 'images' | 'status' | 'createdAt' | 'updatedAt'>, id?: number): Promise<number> {
  const now = new Date().toISOString();
  if (id) {
    const current = await db.items.get(id);
    // A new expiry date earns fresh alerts.
    const resetAlerts = current && current.expiryDate !== fields.expiryDate ? { notifiedSoonAt: undefined, notifiedExpiredAt: undefined } : {};
    await db.items.update(id, { ...fields, ...resetAlerts, updatedAt: now });
    return id;
  }
  return db.items.add({ ...fields, images: [], status: 'active', createdAt: now, updatedAt: now });
}

export async function setDisposed(ids: number[], disposed: boolean) {
  const disposedAt = disposed ? new Date().toISOString() : undefined;
  await db.items.where('id').anyOf(ids).modify({ status: disposed ? 'disposed' : 'active', disposedAt });
}

const REMOVE_KEY = 'mw.driveTrash';
const HIDDEN = 'hidden:';

type Stored = { driveFileId: string; hidden?: boolean };

/** Drive files to remove once Drive is reachable. Kept in localStorage so it survives reloads. */
export function queueRemoval(files: Stored[]) {
  const ids = files.filter((f) => f.driveFileId).map((f) => (f.hidden ? HIDDEN : '') + f.driveFileId);
  if (!ids.length) return;
  try {
    const queued: string[] = JSON.parse(localStorage.getItem(REMOVE_KEY) ?? '[]');
    localStorage.setItem(REMOVE_KEY, JSON.stringify([...new Set([...queued, ...ids])]));
  } catch {}
}

/** Removes a file from the hidden folder for good, or moves one in the visible folder to the Drive trash. */
export const removeStored = (f: Stored) => (f.hidden ? removeHidden(f.driveFileId) : trashVisible(f.driveFileId));

/** Removes the queued files. Called with each upload sync. */
export async function flushRemovals() {
  if (!hasDriveAccess() || !navigator.onLine) return;
  let queued: string[];
  try {
    queued = JSON.parse(localStorage.getItem(REMOVE_KEY) ?? '[]');
  } catch {
    return;
  }
  const done = new Set<string>();
  for (const id of queued) {
    const hidden = id.startsWith(HIDDEN);
    await removeStored({ hidden, driveFileId: hidden ? id.slice(HIDDEN.length) : id }).then(() => done.add(id), () => undefined);
  }
  try {
    const now: string[] = JSON.parse(localStorage.getItem(REMOVE_KEY) ?? '[]');
    localStorage.setItem(REMOVE_KEY, JSON.stringify(now.filter((id) => !done.has(id))));
  } catch {}
}

export async function deleteItems(ids: number[]) {
  const items = await db.items.bulkGet(ids);
  await db.transaction('rw', db.items, db.pendingUploads, async () => {
    await db.pendingUploads.where('itemId').anyOf(ids).delete();
    await db.items.bulkDelete(ids);
  });
  queueRemoval(items.flatMap((i) => i?.images ?? []));
  await flushRemovals();
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** Adds photos: a small thumbnail is kept with the item, the full photo uploads to Drive. */
export async function addItemImages(itemId: number, files: File[]) {
  const item = await db.items.get(itemId);
  const taken = item?.images.length ?? 0;
  const prepared = await Promise.all(
    files.filter((f) => isImage(f)).map(async (file, i) => {
      const thumb = await toJpeg(file, 320, 0.72);
      const full = (await toJpeg(file, 2000, 0.85)) ?? file;
      const image: ItemImage = {
        id: uid(),
        // Named after the item, not the camera's random filename.
        name: `${item?.name ?? 'Photo'}${taken + i ? ` (${taken + i + 1})` : ''}.${full === file ? (file.name.match(/\.(\w+)$/)?.[1] ?? 'jpg') : 'jpg'}`,
        mimeType: full.type || file.type,
        driveFileId: '',
        syncState: 'pending',
        thumb: thumb ? await dataUrl(thumb) : undefined,
      };
      return { image, blob: full };
    }),
  );
  if (!prepared.length) return 0;
  await db.transaction('rw', db.items, db.pendingUploads, async () => {
    await db.items
      .where('id')
      .equals(itemId)
      .modify((i) => {
        i.images = [...i.images, ...prepared.map((p) => p.image)];
      });
    await db.pendingUploads.bulkAdd(prepared.map((p) => ({ docId: p.image.id, itemId, blob: p.blob })));
  });
  return prepared.length;
}

export async function removeItemImage(itemId: number, image: ItemImage) {
  await db.transaction('rw', db.items, db.pendingUploads, async () => {
    await db.items
      .where('id')
      .equals(itemId)
      .modify((i) => {
        i.images = i.images.filter((x) => x.id !== image.id);
      });
    await db.pendingUploads.delete(image.id);
  });
  queueRemoval([image]);
  await flushRemovals();
}

/** Full-size photo: the local copy while it waits to upload, otherwise from Drive. */
export async function getItemImageBlob(image: ItemImage): Promise<Blob> {
  const local = await db.pendingUploads.get(image.id);
  if (local) return local.blob;
  return downloadDriveFile(image.driveFileId);
}
