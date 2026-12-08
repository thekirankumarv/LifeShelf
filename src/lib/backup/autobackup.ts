'use client';

import { useSyncExternalStore } from 'react';
import { db, getSettings } from '@/lib/db';
import { buildBackup, listDriveBackups, saveBackupToDrive, type BackupFile } from '@/lib/backup/backup';
import { selectBackupsToPrune, shouldAutoBackup } from '@/lib/backup/backup-rules';
import { DriveAuthError, deleteDriveFile } from '@/lib/google/drive';
import { hasDriveAccess, useAuth } from '@/lib/google/auth';
import { syncPendingUploads } from '@/lib/documents';

// Bookkeeping lives in localStorage, not the database, so recording a backup never counts as a change to back up.
const HASH_KEY = 'mw.backup.hash';
const AT_KEY = 'mw.backup.at';
// Set once this device has chosen to restore, start fresh, or keep its own data.
const DECIDED_KEY = 'mw.backup.decided';

type BackupState = {
  lastAt: number | null;
  lastHash: string | null;
  currentHash: string | null;
  running: boolean;
  decided: boolean;
  /** Drive already holds backups from another device and this one hasn't chosen what to do. */
  driveHasBackups: boolean;
};

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

const SERVER: BackupState = { lastAt: null, lastHash: null, currentHash: null, running: false, decided: true, driveHasBackups: false };
let state: BackupState = { ...SERVER };
const listeners = new Set<() => void>();
const set = (next: Partial<BackupState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
let loaded = false;
const load = () => {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  const lastHash = read(HASH_KEY);
  state = { ...state, lastAt: Number(read(AT_KEY)) || null, lastHash, decided: read(DECIDED_KEY) === '1' || !!lastHash };
};

/** Records that this device chose to restore, start fresh or keep its own data; automatic backups may begin. */
export function markDecided() {
  write(DECIDED_KEY, '1');
  set({ decided: true, driveHasBackups: false });
}

/** Fingerprint of what a backup would contain, ignoring the export timestamp. */
async function fingerprint(b: BackupFile) {
  const bytes = new TextEncoder().encode(JSON.stringify([b.products, b.items, b.categories, b.settings]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function refreshBackupState() {
  load();
  set({ currentHash: await fingerprint(await buildBackup()) });
}

function remember(hash: string) {
  const now = Date.now();
  write(HASH_KEY, hash);
  write(AT_KEY, String(now));
  set({ lastHash: hash, lastAt: now, currentHash: hash });
}

let running = false;

// Building a backup reads every record and photo, so it is only rebuilt after local data changes.
let dirty = true;
let cached: { data: BackupFile; hash: string } | null = null;
let watching = false;
function watchChanges() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const touch = () => {
    dirty = true;
  };
  for (const table of [db.products, db.items, db.categories, db.settings]) {
    table.hook('creating', touch);
    table.hook('updating', touch);
    table.hook('deleting', touch);
  }
  // Another tab may have changed the data while this one was hidden.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && touch());
}

/**
 * Backs up to Drive when data changed and it is safe to, then trims old automatic backups.
 * `force` backs up even when nothing changed or automatic backups are off (used before erasing a device).
 */
export async function runAutoBackup({ force = false } = {}): Promise<'saved' | 'skipped' | 'failed'> {
  load();
  watchChanges();
  if (running) return 'skipped';
  if (!force && !dirty && cached && cached.hash === state.lastHash) return 'skipped';
  running = true;
  try {
    const settings = await getSettings();
    const rootId = settings.googleDriveFolderId;
    const driveReady = !!rootId && !!hasDriveAccess();
    if (driveReady && navigator.onLine && !state.decided && !force) {
      // First device for this Drive: nothing to restore, so backups can start right away.
      const existing = await listDriveBackups(rootId!);
      if (existing.length === 0) markDecided();
      else set({ driveHasBackups: true });
    }
    if (force || dirty || !cached) {
      dirty = false;
      const built = await buildBackup();
      cached = { data: built, hash: await fingerprint(built) };
      set({ currentHash: cached.hash });
    }
    const { data, hash } = cached;
    const go = shouldAutoBackup({
      enabled: force || settings.autoBackup !== false,
      online: navigator.onLine,
      // No token while another account's sign-in is pending, so this also covers account mismatches.
      driveReady,
      accountMismatch: false,
      decided: force || state.decided,
      purchases: data.products.length + data.items.length,
      hash,
      lastHash: force ? null : state.lastHash,
      lastAutoAt: force ? null : state.lastAt,
      now: Date.now(),
    });
    if (!go) return 'skipped';
    set({ running: true });
    await saveBackupToDrive(rootId!, 'auto', { ...data, exportedAt: new Date().toISOString() });
    remember(hash);
    await prune(rootId!).catch(() => undefined);
    return 'saved';
  } catch (e) {
    dirty = true;
    if (!(e instanceof DriveAuthError)) console.warn('Automatic backup failed', e);
    return 'failed';
  } finally {
    running = false;
    set({ running: false });
  }
}

async function prune(rootId: string) {
  // Any listing failure throws before anything is trashed.
  const files = await listDriveBackups(rootId);
  for (const id of selectBackupsToPrune(files, Date.now())) await deleteDriveFile(id);
}

type EraseRisk = { pendingFiles: number; unsavedSince: number | null; purchases: number };

/**
 * Before this device's data is erased: uploads waiting files and saves a fresh backup if Drive is connected,
 * then reports anything that would still be lost.
 */
export async function prepareForErase(): Promise<EraseRisk> {
  const purchases = (await db.products.count()) + (await db.items.count());
  if (purchases > 0 && hasDriveAccess() && navigator.onLine) {
    await syncPendingUploads().catch(() => undefined);
    await runAutoBackup({ force: true });
  }
  return describeRisk(purchases);
}

/** What erasing now would lose, without trying to back anything up first. */
export async function describeRisk(purchases?: number): Promise<EraseRisk> {
  load();
  const count = purchases ?? (await db.products.count()) + (await db.items.count());
  await refreshBackupState();
  const unsaved = count > 0 && state.currentHash !== state.lastHash;
  return { pendingFiles: await db.pendingUploads.count(), unsavedSince: unsaved ? (state.lastAt ?? 0) : null, purchases: count };
}

export function describeLoss(r: EraseRisk): string | null {
  const parts: string[] = [];
  if (r.pendingFiles) parts.push(`${r.pendingFiles} document${r.pendingFiles === 1 ? '' : 's'} not uploaded to Drive`);
  if (r.unsavedSince !== null)
    parts.push(r.unsavedSince ? `changes made since ${new Date(r.unsavedSince).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : `all ${r.purchases} records, which were never backed up`);
  return parts.length ? parts.join(' and ') : null;
}

export function useBackupState() {
  load();
  const s = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => SERVER,
  );
  const { hasToken } = useAuth();
  return { ...s, unsaved: !!s.currentHash && s.currentHash !== s.lastHash, connected: hasToken };
}
