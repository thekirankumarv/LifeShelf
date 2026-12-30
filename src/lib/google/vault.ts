'use client';

import { getSettings } from '@/lib/db';
import { canReadEarlierFiles } from '@/lib/google/auth';
import { FOLDER_MIME, listVisible, type DriveFile } from '@/lib/google/drive';

/*
 * LifeShelf keeps its files in Drive's hidden app folder, as one flat list:
 *
 *   file_<id>                      a document or photo, named after its id on the record that owns it
 *   backup_<auto|manual>_<n>       a backup of n records
 *
 * Names come from the records, so any device or restored backup finds its files without a lookup table.
 *
 * Earlier versions used a visible LifeShelf folder. It is only ever read: files are copied out of it, never changed
 * or removed. The `mywarranty` tag comes from the app's first name.
 */

export const fileName = (id: string) => `file_${id}`;
export const backupName = (kind: 'auto' | 'manual', records: number) => `backup_${kind}_${records}`;
export const BACKUP_NAME = /^backup_(auto|manual)_(\d+)$/;

const tagged = (value: string) => `appProperties has { key='mywarranty' and value='${value}' }`;
const FOLDER = `mimeType = '${FOLDER_MIME}' and trashed = false`;

/** Backups in the visible folder of earlier versions, newest first. */
export async function listEarlierBackups(): Promise<DriveFile[]> {
  if (!canReadEarlierFiles()) return [];
  const { googleDriveFolderId } = await getSettings();
  const root =
    googleDriveFolderId ??
    (await listVisible(`${tagged('root')} and ${FOLDER}`))[0]?.id ??
    (await listVisible(`(name = 'LifeShelf' or name = 'MyWarranty') and ${FOLDER} and 'root' in parents`))[0]?.id;
  if (!root) return [];
  const [folder] = await listVisible(`(${tagged('backups')} or name = 'Backups') and '${root}' in parents and ${FOLDER}`);
  return folder ? listVisible(`'${folder.id}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`) : [];
}
