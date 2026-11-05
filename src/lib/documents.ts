'use client';

import { db, getSettings, uid, updateSettings, type DocumentKind, type ItemImage, type Product, type ProductDocument } from '@/lib/db';
import {
  DriveAuthError,
  DriveError,
  createDriveFolder,
  deleteDriveFile,
  downloadDriveFile,
  getDriveFileMetadata,
  isFolderMissing,
  renameDriveFile,
  updateDriveFile,
  replaceDriveFile,
  listDriveFiles,
  uploadFileToDrive,
  type DriveMeta,
} from '@/lib/google/drive';
import { getAccessToken } from '@/lib/google/auth';
import { safeDriveLink } from '@/lib/backup/sanitize';
import { flushDriveTrash } from '@/lib/items';
import { documentMeta, ensureLayout, forgetLayout, itemImageMeta, purchaseFolderMeta, purchaseFolderName } from '@/lib/google/vault';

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
    await db.pendingUploads.put({ docId: doc.id, productId, blob: file, replaceFileId: doc.driveFileId || undefined });
  });
  void syncPendingUploads();
}

export async function renameDocument(productId: number, doc: ProductDocument, name: string) {
  if (doc.driveFileId) await renameDriveFile(doc.driveFileId, name);
  await patchDoc(productId, doc.id, { name });
}

export async function deleteDocument(productId: number, doc: ProductDocument, alsoFromDrive: boolean) {
  if (alsoFromDrive && doc.driveFileId && doc.syncState !== 'missing') await deleteDriveFile(doc.driveFileId);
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

async function ensureProductFolder(product: Product, rootId: string): Promise<string> {
  if (product.driveFolderId) return product.driveFolderId;
  const { purchasesId } = await ensureLayout(rootId);
  const folder = await createDriveFolder(purchaseFolderName(product), purchasesId, purchaseFolderMeta(product));
  await db.products.update(product.id!, { driveFolderId: folder.id });
  product.driveFolderId = folder.id;
  return folder.id;
}

/** Keeps the purchase's Drive folder named after it. Offline or signed out, "Sync now" catches up later. */
export async function syncProductFolderName(productId: number) {
  const product = await db.products.get(productId);
  if (!product?.driveFolderId || !getAccessToken() || !navigator.onLine) return;
  await updateDriveFile(product.driveFolderId, { name: purchaseFolderName(product), ...purchaseFolderMeta(product) }).catch(() => undefined);
}

/** Creates the purchase's Drive subfolder up front when Drive is ready; harmless to skip. */
export async function tryCreateProductFolder(productId: number) {
  const { googleDriveFolderId } = await getSettings();
  const product = await db.products.get(productId);
  if (!googleDriveFolderId || !product || !getAccessToken() || !navigator.onLine) return;
  await ensureProductFolder(product, googleDriveFolderId).catch(() => undefined);
}

let syncing: Promise<SyncResult> | null = null;
type SyncResult = { uploaded: number; failed: number; blocked?: 'offline' | 'auth' | 'no-folder' };

export function syncPendingUploads(): Promise<SyncResult> {
  // The Web Lock stops the installed app and a browser tab from uploading the same file at once.
  syncing ??= lockedUploads().finally(() => (syncing = null));
  return syncing;
}

/**
 * Uploads once per local id: each file is tagged with it, so an upload that finished but was never recorded
 * (page closed mid-sync) is picked up instead of sent again.
 */
async function uploadOnce(id: string, blob: Blob, name: string, folderId: string, meta: DriveMeta) {
  const [prior] = await listDriveFiles(`'${folderId}' in parents and appProperties has { key='uploadId' and value='${id}' } and trashed = false`);
  return prior ?? uploadFileToDrive(blob, name, folderId, { ...meta, appProperties: { ...meta.appProperties, uploadId: id } });
}

const lockedUploads = async (): Promise<SyncResult> => (navigator.locks ? navigator.locks.request('mw-uploads', runUploads) : runUploads());

async function runUploads(): Promise<SyncResult> {
  const result: SyncResult = { uploaded: 0, failed: 0 };
  if (!navigator.onLine) return { ...result, blocked: 'offline' };
  if (!getAccessToken()) return { ...result, blocked: 'auth' };
  const { googleDriveFolderId: rootId } = await getSettings();
  if (!rootId) return { ...result, blocked: 'no-folder' };

  await flushDriveTrash();
  for (const item of await db.pendingUploads.toArray()) {
    if (item.itemId !== undefined) {
      const outcome = await uploadItemImage(item.itemId, item.docId, item.blob, rootId);
      if (outcome === 'auth') return { ...result, blocked: 'auth' };
      if (outcome === 'ok') result.uploaded++;
      if (outcome === 'failed') result.failed++;
      continue;
    }
    if (item.productId === undefined) {
      await db.pendingUploads.delete(item.docId);
      continue;
    }
    const product = await db.products.get(item.productId);
    const doc = product?.documents.find((d) => d.id === item.docId);
    if (!product || !doc) {
      await db.pendingUploads.delete(item.docId);
      continue;
    }
    try {
      const toFolder = async () =>
        uploadOnce(doc.id, item.blob, doc.name, await ensureProductFolder(product, rootId), documentMeta(product, doc.type));
      let file;
      try {
        file = item.replaceFileId ? await replaceDriveFile(item.replaceFileId, item.blob) : await toFolder();
      } catch (e) {
        if (!isFolderMissing(e)) throw e;
        // The replaced file or the purchase folder was deleted in Drive.
        try {
          file = await toFolder();
        } catch (e2) {
          if (!isFolderMissing(e2)) throw e2;
          await db.products.update(product.id!, { driveFolderId: undefined });
          product.driveFolderId = undefined;
          file = await toFolder();
        }
      }
      await db.transaction('rw', db.products, db.pendingUploads, async () => {
        await patchDoc(product.id!, doc.id, {
          driveFileId: file.id,
          webViewLink: safeDriveLink(file.webViewLink),
          syncState: 'synced',
        });
        await db.pendingUploads.delete(item.docId);
      });
      result.uploaded++;
    } catch (e) {
      if (e instanceof DriveAuthError) return { ...result, blocked: 'auth' };
      if (e instanceof DriveError && e.status === 404 && (await isRootMissing(rootId))) {
        forgetLayout(rootId);
        return { ...result, blocked: 'no-folder' };
      }
      await patchDoc(product.id!, doc.id, { syncState: 'error' });
      result.failed++;
    }
  }
  await updateSettings({ lastSyncAt: new Date().toISOString() });
  return result;
}

async function patchItemImage(itemId: number, imageId: string, changes: Partial<ItemImage>) {
  await db.items
    .where('id')
    .equals(itemId)
    .modify((i) => {
      i.images = i.images.map((x) => (x.id === imageId ? { ...x, ...changes } : x));
    });
}

async function uploadItemImage(itemId: number, imageId: string, blob: Blob, rootId: string): Promise<'ok' | 'gone' | 'auth' | 'failed'> {
  const owner = await db.items.get(itemId);
  const image = owner?.images.find((x) => x.id === imageId);
  if (!owner || !image) {
    await db.pendingUploads.delete(imageId);
    return 'gone';
  }
  try {
    const layout = await ensureLayout(rootId);
    const folder = owner.section === 'medicine' ? layout.medicinesId : layout.groceriesId;
    const file = await uploadOnce(imageId, blob, image.name.startsWith(owner.name) ? image.name : `${owner.name} - ${image.name}`, folder, itemImageMeta(owner));
    await db.transaction('rw', db.items, db.pendingUploads, async () => {
      await patchItemImage(itemId, imageId, { driveFileId: file.id, webViewLink: safeDriveLink(file.webViewLink), syncState: 'synced' });
      await db.pendingUploads.delete(imageId);
    });
    return 'ok';
  } catch (e) {
    if (e instanceof DriveAuthError) return 'auth';
    if (isFolderMissing(e)) forgetLayout(rootId);
    await patchItemImage(itemId, imageId, { syncState: 'error' });
    return 'failed';
  }
}

async function isRootMissing(rootId: string) {
  try {
    const f = await getDriveFileMetadata(rootId);
    return !!f.trashed;
  } catch (e) {
    return isFolderMissing(e);
  }
}

type VerifyResult = { checked: number; missing: number; rootOk: boolean };

/**
 * Checks every linked file still exists and tidies the Drive layout: purchase folders are named after the purchase
 * and live under Purchases/. Never deletes local records; flags missing files instead.
 */
export async function verifyDriveFiles(): Promise<VerifyResult> {
  const { googleDriveFolderId: rootId } = await getSettings();
  const rootOk = !!rootId && !(await isRootMissing(rootId));
  const out: VerifyResult = { checked: 0, missing: 0, rootOk };
  if (rootId && !rootOk) forgetLayout(rootId);
  const purchasesId = rootOk ? (await ensureLayout(rootId!)).purchasesId : null;
  for (const p of await db.products.toArray()) {
    if (p.driveFolderId) {
      const folder = await getDriveFileMetadata(p.driveFolderId).catch((e) => {
        if (e instanceof DriveAuthError) throw e;
        return isFolderMissing(e) ? 'missing' : null;
      });
      // A missing folder is recreated on the next upload.
      if (folder === 'missing' || (folder && folder.trashed)) await db.products.update(p.id!, { driveFolderId: undefined });
      else if (folder) {
        const misplaced = purchasesId && !folder.parents?.includes(purchasesId);
        if (misplaced || folder.name !== purchaseFolderName(p) || !folder.description) {
          await updateDriveFile(
            folder.id,
            { name: purchaseFolderName(p), ...purchaseFolderMeta(p) },
            misplaced ? { addParents: purchasesId!, removeParents: (folder.parents ?? []).join(',') } : undefined,
          );
        }
      }
    }
    for (const doc of p.documents) {
      if (!doc.driveFileId || doc.syncState === 'pending') continue;
      out.checked++;
      try {
        const meta = await getDriveFileMetadata(doc.driveFileId);
        const missing = !!meta.trashed;
        if (missing) out.missing++;
        await patchDoc(p.id!, doc.id, {
          syncState: missing ? 'missing' : 'synced',
          name: meta.name,
          webViewLink: safeDriveLink(meta.webViewLink),
        });
      } catch (e) {
        if (e instanceof DriveAuthError) throw e;
        if (isFolderMissing(e)) {
          out.missing++;
          await patchDoc(p.id!, doc.id, { syncState: 'missing' });
        }
      }
    }
  }
  for (const item of await db.items.toArray()) {
    for (const image of item.images) {
      if (!image.driveFileId || image.syncState === 'pending') continue;
      out.checked++;
      const meta = await getDriveFileMetadata(image.driveFileId).catch((e) => {
        if (e instanceof DriveAuthError) throw e;
        return isFolderMissing(e) ? null : undefined;
      });
      if (meta === undefined) continue;
      const missing = !meta || !!meta.trashed;
      if (missing) out.missing++;
      await patchItemImage(item.id!, image.id, { syncState: missing ? 'missing' : 'synced' });
    }
  }
  await updateSettings({ lastSyncAt: new Date().toISOString() });
  return out;
}
