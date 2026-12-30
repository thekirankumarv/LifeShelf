'use client';

import { db, getSettings, uid, updateSettings, usesDrive, type DocumentKind, type ProductDocument } from '@/lib/db';
import {
  DriveAuthError,
  createHidden,
  downloadDriveFile,
  getDriveFileMetadata,
  isMissing,
  listHidden,
  removeHidden,
  replaceHidden,
  type DriveFile,
} from '@/lib/google/drive';
import { canReadEarlierFiles, hasDriveAccess } from '@/lib/google/auth';
import { flushRemovals, removeStored } from '@/lib/items';
import { fileName } from '@/lib/google/vault';

export const DOC_KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Invoice',
  bill: 'Bill scan',
  warranty_card: 'Warranty card',
  other: 'Other',
};

async function patchDoc(productId: number, docId: string, changes: Partial<ProductDocument> | null) {
  await db.products
    .where('id')
    .equals(productId)
    .modify((p) => {
      p.documents = changes
        ? p.documents.map((d) => (d.id === docId ? { ...d, ...changes } : d))
        : p.documents.filter((d) => d.id !== docId);
    });
}

/** Saves files locally right away; they upload to Drive when online and connected. */
export async function attachDocuments(productId: number, files: File[], type: DocumentKind) {
  const docs: ProductDocument[] = files.map((f) => ({
    id: uid(),
    name: f.name,
    type,
    driveFileId: '',
    mimeType: f.type,
    size: f.size,
    addedAt: new Date().toISOString(),
    syncState: 'pending',
  }));
  await db.transaction('rw', db.products, db.pendingUploads, async () => {
    await db.products
      .where('id')
      .equals(productId)
      .modify((p) => {
        p.documents = [...p.documents, ...docs];
      });
    await db.pendingUploads.bulkAdd(docs.map((d, i) => ({ docId: d.id, productId, blob: files[i] })));
  });
  void syncPendingUploads();
}

export async function replaceDocument(productId: number, doc: ProductDocument, file: File) {
  await db.transaction('rw', db.products, db.pendingUploads, async () => {
    await patchDoc(productId, doc.id, { mimeType: file.type, size: file.size, syncState: 'pending' });
    await db.pendingUploads.put({ docId: doc.id, productId, blob: file, replaces: !!doc.driveFileId });
  });
  void syncPendingUploads();
}

export const renameDocument = (productId: number, doc: ProductDocument, name: string) => patchDoc(productId, doc.id, { name });

export async function deleteDocument(productId: number, doc: ProductDocument, alsoFromDrive: boolean) {
  if (alsoFromDrive && doc.driveFileId && doc.syncState !== 'missing') await removeStored(doc);
  await db.transaction('rw', db.products, db.pendingUploads, async () => {
    await patchDoc(productId, doc.id, null);
    await db.pendingUploads.delete(doc.id);
  });
}

/** Local copy first (pending uploads), then Drive. */
export async function getDocumentBlob(doc: ProductDocument): Promise<Blob> {
  const local = await db.pendingUploads.get(doc.id);
  if (local) return local.blob;
  return downloadDriveFile(doc.driveFileId);
}

let syncing: Promise<SyncResult> | null = null;
type SyncResult = { uploaded: number; failed: number; blocked?: 'offline' | 'auth' | 'off' };

export function syncPendingUploads(): Promise<SyncResult> {
  // The Web Lock stops the installed app and a browser tab from uploading the same file at once.
  syncing ??= lockedUploads().finally(() => (syncing = null));
  return syncing;
}

const lockedUploads = async (): Promise<SyncResult> => (navigator.locks ? navigator.locks.request('mw-uploads', runUploads) : runUploads());

/** Uploads a file and makes sure all of it arrived. */
async function send(blob: Blob, name: string, over?: DriveFile) {
  const file = over ? await replaceHidden(over.id, blob) : await createHidden(blob, name);
  if (Number(file.size) === blob.size) return file;
  if (!over) await removeHidden(file.id);
  throw new Error('The file did not reach Drive in full. LifeShelf will try again.');
}

/**
 * Files are named after their local id, so an upload that finished but was never recorded (page closed mid-sync)
 * is picked up instead of sent again.
 */
async function uploadOnce({ docId, blob, replaces }: { docId: string; blob: Blob; replaces?: boolean }) {
  const [prior] = await listHidden(fileName(docId));
  return prior && !replaces ? prior : send(blob, fileName(docId), prior);
}

type Stored = Pick<ProductDocument, 'driveFileId' | 'syncState' | 'hidden'>;
type Owner = { productId?: number; itemId?: number };

/** Updates a document or photo. False when it no longer exists, or `when` says it has changed since. */
async function patchStored(owner: Owner, id: string, changes: Partial<Stored>, when: (f: Stored) => boolean = () => true) {
  let found = false;
  const patch = <T extends Stored & { id: string }>(files: T[]) =>
    files.map((f) => {
      if (f.id !== id || !when(f)) return f;
      found = true;
      return { ...f, ...changes };
    });
  if (owner.productId !== undefined) await db.products.where('id').equals(owner.productId).modify((p) => void (p.documents = patch(p.documents)));
  else await db.items.where('id').equals(owner.itemId!).modify((i) => void (i.images = patch(i.images)));
  return found;
}

const stored = (file: DriveFile) => ({ driveFileId: file.id, syncState: 'synced', hidden: true }) as const;

async function runUploads(): Promise<SyncResult> {
  const result: SyncResult = { uploaded: 0, failed: 0 };
  if (!navigator.onLine) return { ...result, blocked: 'offline' };
  if (!hasDriveAccess()) return { ...result, blocked: 'auth' };
  if (!usesDrive(await getSettings())) return { ...result, blocked: 'off' };

  try {
    await flushRemovals();
    for (const item of await db.pendingUploads.toArray()) {
      if (!(await patchStored(item, item.docId, {}))) {
        await db.pendingUploads.delete(item.docId);
        continue;
      }
      try {
        const file = await uploadOnce(item);
        const kept = await db.transaction('rw', db.products, db.items, db.pendingUploads, async () => {
          const found = await patchStored(item, item.docId, stored(file));
          await db.pendingUploads.delete(item.docId);
          return found;
        });
        // Deleted while it was uploading.
        if (!kept) await removeHidden(file.id);
        result.uploaded++;
      } catch (e) {
        if (e instanceof DriveAuthError) throw e;
        await patchStored(item, item.docId, { syncState: 'error' });
        result.failed++;
      }
    }
    await copyEarlierFiles();
  } catch (e) {
    if (e instanceof DriveAuthError) return { ...result, blocked: 'auth' };
    throw e;
  }
  await updateSettings({ lastSyncAt: new Date().toISOString() });
  return result;
}

/** Every document and photo that has reached Drive. */
async function storedFiles() {
  const [products, items] = await Promise.all([db.products.toArray(), db.items.toArray()]);
  return [
    ...products.flatMap((p) => p.documents.map((file) => ({ owner: { productId: p.id } as Owner, file }))),
    ...items.flatMap((i) => i.images.map((file) => ({ owner: { itemId: i.id } as Owner, file }))),
  ].filter(({ file }) => file.driveFileId && file.syncState !== 'pending');
}

export const isEarlier = (f: Stored) => !!f.driveFileId && !f.hidden;

/** Files that could not be copied are left as they are and tried again the next time the app opens. */
const tried = new Set<string>();

/**
 * Copies files from the visible folder of earlier versions into the hidden one. A record only switches over once its
 * copy is complete, and the original is never changed, so this can stop anywhere and be run again.
 */
async function copyEarlierFiles() {
  const todo = (await storedFiles()).filter(({ file }) => isEarlier(file) && !tried.has(file.id));
  if (!todo.length) return;
  const copies = new Map((await listHidden()).reverse().map((f) => [f.name, f]));
  for (const { owner, file } of todo) {
    try {
      const old = canReadEarlierFiles() ? await getDriveFileMetadata(file.driveFileId).catch((e) => (isMissing(e) ? null : Promise.reject(e))) : null;
      const prior = copies.get(fileName(file.id));
      let copy = prior;
      // Another device may have made the copy, then an older version of the app replaced the original.
      if (old && !old.trashed && (!prior || (old.modifiedTime ?? '') > (prior.modifiedTime ?? ''))) {
        const blob = await downloadDriveFile(file.driveFileId);
        if (old.size && Number(old.size) !== blob.size) throw new Error('The file did not download in full.');
        copy = await send(blob, fileName(file.id), prior);
      }
      if (!copy) {
        if (canReadEarlierFiles()) tried.add(file.id);
        continue;
      }
      const switched = await patchStored(owner, file.id, stored(copy), (f) => f.driveFileId === file.driveFileId && f.syncState !== 'pending');
      // Deleted or replaced on this device meanwhile. A pending replacement finds the copy by name.
      if (!switched && !prior && !(await db.pendingUploads.get(file.id))) await removeHidden(copy.id);
    } catch (e) {
      if (e instanceof DriveAuthError) throw e;
      tried.add(file.id);
      console.warn('A file could not be copied to the hidden folder', e);
    }
  }
}

type VerifyResult = { checked: number; missing: number };

/** Checks every linked file still exists. Never deletes local records; flags missing files instead. */
export async function verifyDriveFiles(): Promise<VerifyResult> {
  const out: VerifyResult = { checked: 0, missing: 0 };
  const hidden = await listHidden();
  const ids = new Set(hidden.map((f) => f.id));
  const names = new Map(hidden.map((f) => [f.name, f]));
  for (const { owner, file } of await storedFiles()) {
    const unchanged = (f: Stored) => f.driveFileId === file.driveFileId && f.syncState !== 'pending';
    if (isEarlier(file)) {
      if (!canReadEarlierFiles()) continue;
      const old = await getDriveFileMetadata(file.driveFileId).catch((e) => (isMissing(e) ? null : Promise.reject(e)));
      out.checked++;
      const missing = !old || !!old.trashed;
      if (missing) out.missing++;
      await patchStored(owner, file.id, { syncState: missing ? 'missing' : 'synced' }, unchanged);
      continue;
    }
    out.checked++;
    const same = ids.has(file.driveFileId) ? undefined : names.get(fileName(file.id));
    const missing = !ids.has(file.driveFileId) && !same;
    if (missing) out.missing++;
    await patchStored(owner, file.id, same ? stored(same) : { syncState: missing ? 'missing' : 'synced' }, unchanged);
  }
  await updateSettings({ lastSyncAt: new Date().toISOString() });
  return out;
}
