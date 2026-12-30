'use client';

import { format } from 'date-fns';
import { db, updateSettings, type AppSettings, type Category, type Item, type Product } from '@/lib/db';
import { createHidden, downloadDriveFile, listHidden, type DriveFile } from '@/lib/google/drive';
import { sanitizeCategory, sanitizeItem, sanitizeProduct, sanitizeSettings } from '@/lib/backup/sanitize';
import { BACKUP_NAME, backupName, listEarlierBackups } from '@/lib/google/vault';
import type { BackupMeta } from '@/lib/backup/backup-rules';

export interface BackupFile {
  app: 'LifeShelf';
  version: 3;
  exportedAt: string;
  products: Product[];
  /** Medicines and groceries. Missing in backups made before these sections existed. */
  items: Item[];
  /** False for backups from before medicines and groceries; restoring those keeps the current items. */
  hasItems: boolean;
  categories: Category[];
  settings?: Partial<AppSettings>;
}

/** Device-specific fields that never travel in a backup. */
const LOCAL_ONLY: (keyof AppSettings)[] = ['driveOn', 'ownerUid', 'ownerEmail', 'lastBackupAt', 'lastSyncAt'];

export async function buildBackup(): Promise<BackupFile> {
  return db.transaction('r', [db.products, db.categories, db.settings, db.items], async () => {
    const settings: Partial<AppSettings> = { ...(await db.settings.get(1)) };
    for (const key of LOCAL_ONLY) delete settings[key];
    return {
      app: 'LifeShelf',
      version: 3,
      exportedAt: new Date().toISOString(),
      products: await db.products.toArray(),
      items: await db.items.toArray(),
      hasItems: true,
      categories: await db.categories.toArray(),
      settings,
    };
  });
}

const gzip = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

export async function backupBlob(data?: BackupFile): Promise<Blob> {
  const { hasItems: _omit, ...file } = data ?? (await buildBackup());
  void _omit;
  const gz = await gzip(JSON.stringify(file));
  return new Blob([gz], { type: 'application/gzip' });
}

export const backupFileName = (kind: 'auto' | 'manual' = 'manual') =>
  `LifeShelf ${kind === 'auto' ? 'automatic' : 'manual'} backup ${format(new Date(), 'yyyy-MM-dd HH.mm')}.json.gz`;

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

/** Reads gzip or plain JSON backups, including v1 exports ({ products, categories }). */
export async function parseBackup(blob: Blob): Promise<BackupFile> {
  if (blob.size > MAX_BACKUP_BYTES) throw new Error('This file is too large to be a LifeShelf backup.');
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const isGzip = head[0] === 0x1f && head[1] === 0x8b;
  const text = isGzip ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await blob.text();
  let data: Partial<Record<keyof BackupFile, unknown>>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a LifeShelf backup (it is not valid JSON).');
  }
  if (!data || !Array.isArray(data.products)) throw new Error('This file has no records, so it is not a LifeShelf backup.');
  return {
    app: 'LifeShelf',
    version: 3,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    products: data.products.map(sanitizeProduct).filter((p): p is Product => !!p),
    items: (Array.isArray(data.items) ? data.items : []).map(sanitizeItem).filter((i): i is Item => !!i),
    hasItems: Array.isArray(data.items),
    categories: (Array.isArray(data.categories) ? data.categories : []).map(sanitizeCategory).filter((c): c is Category => !!c),
    settings: sanitizeSettings(data.settings),
  };
}

/** Replaces all local records atomically: if anything fails, nothing changes. */
export async function restoreBackup(data: BackupFile) {
  await db.transaction('rw', [db.products, db.categories, db.settings, db.pendingUploads, db.items], async () => {
    const localFiles = new Set(await db.pendingUploads.toCollection().primaryKeys());
    if (data.hasItems) await db.items.clear();
    if (data.hasItems) await db.items.bulkPut(
      data.items.map((i) => ({
        ...i,
        images: i.images.map((x) => (x.syncState === 'pending' && !localFiles.has(x.id) ? { ...x, syncState: 'missing' as const } : x)),
      })),
    );
    await db.products.clear();
    await db.products.bulkPut(
      data.products.map((p) => ({
        ...p,
        // Files that never reached Drive on the old device can't be recovered here.
        documents: p.documents.map((d) => (d.syncState === 'pending' && !localFiles.has(d.id) ? { ...d, syncState: 'missing' as const } : d)),
      })),
    );
    if (data.categories.length) {
      await db.categories.clear();
      await db.categories.bulkPut(data.categories);
    }
    const names = new Set((await db.categories.toArray()).map((c) => c.name));
    for (const name of new Set(data.products.map((p) => p.category).filter(Boolean))) {
      if (!names.has(name)) await db.categories.add({ name, isDefault: false });
    }
    const current = await db.settings.get(1);
    const restored = sanitizeSettings(data.settings);
    if (current?.googleDriveFolderId) delete restored.googleDriveFolderId;
    await db.settings.put({ ...current!, ...restored, id: 1 });
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "8 warranties, 6 medicines and 7 groceries". */
export function describeContents(products: number, items: Pick<Item, 'section'>[]): string {
  const count = (section: Item['section']) => items.filter((i) => i.section === section).length;
  const care = count('care');
  const parts = [plural(products, 'warranty', 'warranties'), plural(count('medicine'), 'medicine', 'medicines'), plural(count('grocery'), 'grocery', 'groceries')];
  // Listed only when present, so older backups read as before.
  if (care) parts.push(plural(care, 'personal care product', 'personal care products'));
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** Everything this device would lose if a restore replaced it. */
export async function localContents() {
  const products = await db.products.count();
  const items = await db.items.toArray();
  return { total: products + items.length, text: describeContents(products, items) };
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveBackupToDrive(kind: 'auto' | 'manual' = 'manual', data?: BackupFile): Promise<DriveFile> {
  const backup = data ?? (await buildBackup());
  const file = await createHidden(await backupBlob(backup), backupName(kind, backup.products.length + backup.items.length));
  await updateSettings({ lastBackupAt: new Date().toISOString() });
  return file;
}

/** `earlier`: still in the visible folder, where it is only read. */
export type DriveBackup = DriveFile & BackupMeta & { earlier: boolean };

/** Every backup, newest first, including those made before backups moved to the hidden folder. */
export async function listDriveBackups(): Promise<DriveBackup[]> {
  const [hidden, earlier] = await Promise.all([listHidden(), listEarlierBackups()]);
  const all = [
    ...hidden.flatMap((f) => {
      const [, kind, records] = BACKUP_NAME.exec(f.name) ?? [];
      return kind ? [{ ...f, kind: kind as BackupMeta['kind'], purchases: Number(records), earlier: false }] : [];
    }),
    ...earlier.map((f) => ({ ...f, kind: f.appProperties?.kind === 'auto' ? ('auto' as const) : ('manual' as const), purchases: Number(f.appProperties?.purchases ?? NaN), earlier: true })),
  ];
  return all.map((f) => ({ ...f, createdTime: f.createdTime ?? f.modifiedTime ?? '' })).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
}

export const fetchDriveBackup = async (fileId: string) => parseBackup(await downloadDriveFile(fileId));
