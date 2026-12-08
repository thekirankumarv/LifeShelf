'use client';

import { ensureAccessToken, hasDriveAccess, invalidateAccessToken } from '@/lib/google/auth';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveAuthError extends Error {
  constructor() {
    super('Google Drive needs to be reconnected.');
  }
}

export class DriveError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  trashed?: boolean;
  webViewLink?: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  description?: string;
  createdTime?: string;
  appProperties?: Record<string, string>;
  capabilities?: { canAddChildren?: boolean; canEdit?: boolean };
}

async function driveFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = await ensureAccessToken();
  if (!token) throw new DriveAuthError();
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    invalidateAccessToken();
    // A server session hands out a fresh token, so a token revoked early gets one retry.
    if (retry && hasDriveAccess()) return driveFetch(url, init, false);
    throw new DriveAuthError();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new DriveError(body?.error?.message ?? `Drive request failed (${res.status})`, res.status);
  }
  return res;
}

const json = <T>(res: Response) => res.json() as Promise<T>;
const FILE_FIELDS = 'id,name,mimeType,trashed,webViewLink,size,modifiedTime,createdTime,parents,description,appProperties';

/** Extra Drive metadata: shown in Drive's details pane (description) or private to this app (appProperties). */
export interface DriveMeta {
  description?: string;
  appProperties?: Record<string, string>;
  folderColorRgb?: string;
}

export const createDriveFolder = async (name: string, parentId?: string, meta: DriveMeta = {}) =>
  json<DriveFile>(
    await driveFetch(`${API}?fields=${FILE_FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: parentId ? [parentId] : undefined, ...meta }),
    }),
  );

/** Drive's multipart and media uploads accept up to 5 MB; anything larger needs a resumable session. */
const SIMPLE_UPLOAD_MAX = 5 * 1024 * 1024;

async function resumableUpload(url: string, method: 'POST' | 'PATCH', metadata: object, file: Blob) {
  const type = file.type || 'application/octet-stream';
  const session = await driveFetch(url.replace(/uploadType=\w+/, 'uploadType=resumable'), {
    method,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type },
    body: JSON.stringify(metadata),
  });
  const location = session.headers.get('Location');
  if (!location) throw new DriveError('Drive did not start the upload. Try again.', 0);
  return json<DriveFile>(await driveFetch(location, { method: 'PUT', headers: { 'Content-Type': type }, body: file }));
}

export const uploadFileToDrive = async (file: Blob, name: string, parentId: string, meta: DriveMeta = {}) => {
  const url = `${UPLOAD}?uploadType=multipart&fields=${FILE_FIELDS}`;
  const metadata = { name, parents: [parentId], mimeType: file.type || undefined, ...meta };
  if (file.size > SIMPLE_UPLOAD_MAX) return resumableUpload(url, 'POST', metadata, file);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);
  return json<DriveFile>(await driveFetch(url, { method: 'POST', body: form }));
};

export const replaceDriveFile = async (fileId: string, file: Blob) =>
  file.size > SIMPLE_UPLOAD_MAX
    ? resumableUpload(`${UPLOAD}/${fileId}?uploadType=media&fields=${FILE_FIELDS}`, 'PATCH', { mimeType: file.type || undefined }, file)
    : json<DriveFile>(
    await driveFetch(`${UPLOAD}/${fileId}?uploadType=media&fields=${FILE_FIELDS}`, {
      method: 'PATCH',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    }),
  );

export const updateDriveFile = async (
  fileId: string,
  metadata: DriveMeta & { name?: string },
  move?: { addParents?: string; removeParents?: string },
) => {
  const params = new URLSearchParams({ fields: FILE_FIELDS, ...move });
  return json<DriveFile>(
    await driveFetch(`${API}/${fileId}?${params}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata),
    }),
  );
};

export const renameDriveFile = (fileId: string, name: string) => updateDriveFile(fileId, { name });

export const listDriveFiles = async (query: string) =>
  (
    await json<{ files: DriveFile[] }>(
      await driveFetch(
        `${API}?q=${encodeURIComponent(query)}&orderBy=createdTime desc&pageSize=1000&fields=files(${FILE_FIELDS})`,
      ),
    )
  ).files;

export const getDriveFileMetadata = async (fileId: string) =>
  json<DriveFile>(await driveFetch(`${API}/${fileId}?fields=${FILE_FIELDS},capabilities(canAddChildren,canEdit)`));

export const downloadDriveFile = async (fileId: string) => (await driveFetch(`${API}/${fileId}?alt=media`)).blob();

/** Moves to Drive trash (recoverable for 30 days) rather than hard-deleting. */
export const deleteDriveFile = async (fileId: string) => {
  await driveFetch(`${API}/${fileId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  return true;
};

type FolderCheck = { ok: true; folder: DriveFile } | { ok: false; reason: string };

/** Confirms the id points at a folder the app can reach and write into. */
export async function validateFolder(folderId: string): Promise<FolderCheck> {
  try {
    const folder = await getDriveFileMetadata(folderId);
    if (folder.mimeType !== FOLDER_MIME) return { ok: false, reason: `"${folder.name}" is a file, not a folder.` };
    if (folder.trashed) return { ok: false, reason: `"${folder.name}" is in the Drive trash. Restore it or pick another folder.` };
    if (folder.capabilities?.canAddChildren === false)
      return { ok: false, reason: `You only have view access to "${folder.name}". Pick a folder you can edit.` };
    return { ok: true, folder };
  } catch (e) {
    if (e instanceof DriveAuthError) throw e;
    if (e instanceof DriveError && e.status === 404)
      return { ok: false, reason: 'The folder was not found, or LifeShelf was not given access to it.' };
    return { ok: false, reason: (e as Error).message };
  }
}

export function parseFolderId(input: string): string {
  const s = input.trim();
  return s.match(/folders\/([\w-]+)/)?.[1] ?? s.match(/[?&]id=([\w-]+)/)?.[1] ?? s;
}

export const isFolderMissing = (e: unknown) => e instanceof DriveError && e.status === 404;
