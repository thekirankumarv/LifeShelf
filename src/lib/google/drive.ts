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
  trashed?: boolean;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  appProperties?: Record<string, string>;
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
const FILE_FIELDS = 'id,name,trashed,size,modifiedTime,createdTime,appProperties';
const HIDDEN = 'appDataFolder';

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

/** Saves a file in the hidden folder. */
export const createHidden = async (file: Blob, name: string) => {
  const url = `${UPLOAD}?uploadType=multipart&fields=${FILE_FIELDS}`;
  const metadata = { name, parents: [HIDDEN], mimeType: file.type || undefined };
  if (file.size > SIMPLE_UPLOAD_MAX) return resumableUpload(url, 'POST', metadata, file);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);
  return json<DriveFile>(await driveFetch(url, { method: 'POST', body: form }));
};

export const replaceHidden = async (fileId: string, file: Blob) => {
  const url = `${UPLOAD}/${fileId}?uploadType=media&fields=${FILE_FIELDS}`;
  if (file.size > SIMPLE_UPLOAD_MAX) return resumableUpload(url, 'PATCH', { mimeType: file.type || undefined }, file);
  return json<DriveFile>(await driveFetch(url, { method: 'PATCH', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }));
};

/** Hidden files have no trash, so this is permanent. A file that is already gone counts as removed. */
export const removeHidden = async (fileId: string) => {
  await driveFetch(`${API}/${fileId}`, { method: 'DELETE' }).catch((e) => {
    if (!isMissing(e)) throw e;
  });
};

async function list(params: Record<string, string>) {
  const files: DriveFile[] = [];
  let page: string | undefined;
  do {
    const query = new URLSearchParams({ ...params, orderBy: 'createdTime desc', pageSize: '1000', fields: `nextPageToken,files(${FILE_FIELDS})`, ...(page && { pageToken: page }) });
    const r = await json<{ files: DriveFile[]; nextPageToken?: string }>(await driveFetch(`${API}?${query}`));
    files.push(...r.files);
    page = r.nextPageToken;
  } while (page);
  return files;
}

const quoted = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`;

/** Files in the hidden folder, newest first. */
export const listHidden = (name?: string) => list({ spaces: HIDDEN, ...(name && { q: `name = ${quoted(name)}` }) });

/** Files LifeShelf made in the person's visible Drive. */
export const listVisible = (q: string) => list({ q });

export const getDriveFileMetadata = async (fileId: string) => json<DriveFile>(await driveFetch(`${API}/${fileId}?fields=${FILE_FIELDS}`));

export const downloadDriveFile = async (fileId: string) => (await driveFetch(`${API}/${fileId}?alt=media`)).blob();

/** For files still in the visible folder: moves them to the Drive trash, where they can be restored for 30 days. */
export const trashVisible = async (fileId: string) => {
  await driveFetch(`${API}/${fileId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch((e) => {
    if (!isMissing(e)) throw e;
  });
};

export const isMissing = (e: unknown) => e instanceof DriveError && e.status === 404;
