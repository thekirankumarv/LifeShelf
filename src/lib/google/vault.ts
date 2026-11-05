'use client';

import { format } from 'date-fns';
import type { DocumentKind, Item, ItemSection, Product } from '@/lib/db';
import { SECTION_LIST } from '@/lib/items';
import { FOLDER_MIME, createDriveFolder, deleteDriveFile, listDriveFiles, updateDriveFile, uploadFileToDrive, type DriveFile, type DriveMeta } from '@/lib/google/drive';
import { parseDay } from '@/lib/warranty';

/*
 * Drive layout, readable by a person browsing their Drive:
 *
 *   LifeShelf/                             green folder, described in Drive's details pane
 *     READ ME - LifeShelf.txt              what this folder is and why not to delete it
 *     Warranties/
 *       Dishwasher - Bosch (bought 2025-11-18)/
 *         invoice.pdf
 *     Medicines/                           photos of medicines
 *     Groceries & Household/               photos of groceries and household items
 *     Personal care/                       photos of skincare, toiletries and cosmetics
 *     Backups/
 *       LifeShelf automatic backup 2026-11-03 09.30.json.gz
 *
 * Every item also carries a private `mywarranty` app property (kept from the app's first name so existing Drive
 * folders are still found), so the app finds its folders again on any device even if someone renames them.
 */

const TAG = 'mywarranty';
const APP_URL = typeof window === 'undefined' ? '' : window.location.origin;

const KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Invoice',
  bill: 'Bill',
  warranty_card: 'Warranty card',
  other: 'Document',
};

const ROOT_NAME = 'LifeShelf';

const ROOT_DESCRIPTION =
  'Created by the LifeShelf app. Holds your warranty invoices, photos of medicines and groceries, and automatic backups of everything you track. ' +
  'Please keep this folder: deleting it removes these files and backups from LifeShelf.';

const README = `LifeShelf
=========

This folder belongs to the LifeShelf app${APP_URL ? ` (${APP_URL})` : ''}.
It keeps your paperwork, photos and backups for everything you track in LifeShelf.

What's inside
-------------
Warranties/             One folder per purchase, with its invoices, bill photos and warranty cards.
Medicines/              Photos of your medicines.
Groceries & Household/  Photos of groceries and household items.
Personal care/          Photos of your skincare, toiletries and cosmetics.
Backups/                Backups of everything in LifeShelf: purchases, warranties, medicines,
                        groceries, personal care, reminders and settings. New ones are added automatically.

Please don't delete this folder
-------------------------------
If you clean up your Google Drive, keep "LifeShelf". Deleting it removes your documents
and the backups you would need to restore LifeShelf on a new phone or computer.
Anything deleted by mistake stays in Google Drive's Bin for 30 days.

Privacy
-------
Only you can see this folder. LifeShelf can only open files it created here.
`;

const tagged = (value: string, parent?: string) =>
  `appProperties has { key='${TAG}' and value='${value}' } and trashed = false${parent ? ` and '${parent}' in parents` : ''}`;

export async function findExistingRoot(): Promise<DriveFile | undefined> {
  const [byTag] = await listDriveFiles(`${tagged('root')} and mimeType = '${FOLDER_MIME}'`);
  if (byTag) return byTag;
  const [byName] = await listDriveFiles(
    `(name = '${ROOT_NAME}' or name = 'MyWarranty') and mimeType = '${FOLDER_MIME}' and trashed = false and 'root' in parents`,
  );
  return byName;
}

export const createRoot = () =>
  createDriveFolder(ROOT_NAME, undefined, {
    description: ROOT_DESCRIPTION,
    appProperties: { [TAG]: 'root' },
    folderColorRgb: '#16a765',
  });

async function ensureChildFolder(parentId: string, tag: string, name: string, description: string, legacyName = name): Promise<string> {
  const [found] = await listDriveFiles(`${tagged(tag, parentId)} and mimeType = '${FOLDER_MIME}'`);
  if (found) {
    if (found.name !== name) await updateDriveFile(found.id, { name, description });
    return found.id;
  }
  // Folders made before tagging existed are adopted by name.
  const [legacy] = await listDriveFiles(`name = '${legacyName}' and '${parentId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`);
  if (legacy) {
    await updateDriveFile(legacy.id, { name, description, appProperties: { [TAG]: tag } });
    return legacy.id;
  }
  return (await createDriveFolder(name, parentId, { description, appProperties: { [TAG]: tag } })).id;
}

async function ensureReadme(rootId: string) {
  const [found] = await listDriveFiles(tagged('readme', rootId));
  if (found?.name === `READ ME - ${ROOT_NAME}.txt`) return;
  if (found) await deleteDriveFile(found.id);
  await uploadFileToDrive(new Blob([README], { type: 'text/plain' }), `READ ME - ${ROOT_NAME}.txt`, rootId, {
    description: `Explains what the ${ROOT_NAME} folder holds. Safe to keep.`,
    appProperties: { [TAG]: 'readme' },
  });
}

type Layout = { purchasesId: string; backupsId: string; sectionIds: Record<ItemSection, string> };
const layouts = new Map<string, Promise<Layout>>();

/** Section subfolders plus the READ ME, created once per root and cached. Renames the app's first folder names. */
export function ensureLayout(rootId: string) {
  let pending = layouts.get(rootId);
  if (!pending) {
    pending = (async () => {
      const [purchasesId, backupsId, ...sectionFolders] = await Promise.all([
        ensureChildFolder(rootId, 'purchases', 'Warranties', 'One folder per purchase, holding its invoices, bill photos and warranty cards. Managed by LifeShelf.', 'Purchases'),
        ensureChildFolder(rootId, 'backups', 'Backups', 'Backups of everything in LifeShelf, used to restore the app on a new device. Managed by LifeShelf.'),
        ...SECTION_LIST.map(({ folder }) => ensureChildFolder(rootId, folder.key, folder.name, folder.description)),
        ensureReadme(rootId),
        renameLegacyRoot(rootId),
      ]);
      const sectionIds = Object.fromEntries(SECTION_LIST.map((c, i) => [c.section, sectionFolders[i] as string])) as Record<ItemSection, string>;
      return { purchasesId: purchasesId as string, backupsId: backupsId as string, sectionIds };
    })();
    pending.catch(() => layouts.delete(rootId));
    layouts.set(rootId, pending);
  }
  return pending;
}

export const forgetLayout = (rootId: string) => layouts.delete(rootId);

async function renameLegacyRoot(rootId: string) {
  const [root] = await listDriveFiles(`${tagged('root')} and name = 'MyWarranty'`);
  if (root?.id === rootId) await updateDriveFile(rootId, { name: ROOT_NAME, description: ROOT_DESCRIPTION });
}

/** Describes a folder the person picked themselves, without overwriting a description they wrote. */
export async function adoptRoot(root: DriveFile) {
  if (root.appProperties?.[TAG] === 'root') return;
  await updateDriveFile(root.id, {
    appProperties: { [TAG]: 'root' },
    ...(root.description ? {} : { description: ROOT_DESCRIPTION }),
  });
}

const clean = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').trim();

export const purchaseFolderName = (p: Product) =>
  clean(`${p.name}${p.brand ? ` - ${p.brand}` : ''} (bought ${p.purchaseDate})`);

const when = (p: Product) => (p.purchaseDate ? format(parseDay(p.purchaseDate), 'MMM d, yyyy') : 'an unknown date');

export const purchaseFolderMeta = (p: Product): DriveMeta => ({
  description: `Warranty documents for ${p.name}${p.brand ? ` (${p.brand}${p.model ? ` ${p.model}` : ''})` : ''}, bought ${when(p)}. Managed by LifeShelf; deleting this folder removes these documents from the app.`,
  appProperties: { [TAG]: 'purchase', productId: String(p.id) },
});

export const documentMeta = (p: Product, kind: DocumentKind): DriveMeta => ({
  description: `${KIND_LABEL[kind]} for ${p.name}${p.brand ? ` (${p.brand})` : ''}, bought ${when(p)}. Saved by LifeShelf.`,
  appProperties: { [TAG]: 'document', productId: String(p.id), kind },
});

export const backupMeta = (kind: 'auto' | 'manual', records: number, device: string): DriveMeta => ({
  description: `${kind === 'auto' ? 'Automatic' : 'Manual'} backup of ${records} record${records === 1 ? '' : 's'} from ${device}. Restore it in LifeShelf under Settings, Backup and restore.`,
  appProperties: { [TAG]: 'backup', kind, purchases: String(records) },
});

export const itemImageMeta = (item: Item): DriveMeta => ({
  description: `Photo of ${item.name}${item.brand ? ` (${item.brand})` : ''}, expires ${item.expiryDate}. Saved by LifeShelf.`,
  appProperties: { [TAG]: 'item-photo', itemId: String(item.id), section: item.section },
});
