'use client';

import { useSyncExternalStore } from 'react';
import { db, seedDefaults } from '@/lib/db';

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file';
const TOKEN_KEY = 'mw.driveToken';
const PROFILE_KEY = 'mw.profile';
// Leave a margin so a request never starts with a token about to expire.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

interface Profile {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

type Pending = { profile: Profile; token: string; expiresIn: number };

type AuthState = {
  ready: boolean;
  user: Profile | null;
  hasToken: boolean;
  /** Set when a different Google account signs in on a device holding another account's data. */
  mismatch: { ownerEmail: string; newEmail: string } | null;
};

let state: AuthState = { ready: false, user: null, hasToken: false, mismatch: null };
let pending: Pending | null = null;
const listeners = new Set<() => void>();

function emit(next: Partial<AuthState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function readToken(): string | null {
  const t = readJson<{ token: string; exp: number }>(sessionStorage, TOKEN_KEY);
  return t && Date.now() < t.exp ? t.token : null;
}

let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  emit({ ready: true, user: readJson<Profile>(localStorage, PROFILE_KEY), hasToken: !!readToken() });
  void loadGis().catch(() => undefined);
}

const SERVER_STATE: AuthState = { ready: false, user: null, hasToken: false, mismatch: null };

export function useAuth(): AuthState {
  start();
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => SERVER_STATE,
  );
}

/* ---------- Google Identity Services ---------- */

type TokenResponse = { access_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
type TokenClient = { requestAccessToken(o?: { prompt?: string; login_hint?: string }): void };
type Gis = {
  accounts: {
    oauth2: {
      initTokenClient(o: {
        client_id: string;
        scope: string;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type: string; message?: string }) => void;
      }): TokenClient;
    };
  };
};

let gisLoading: Promise<Gis> | null = null;

function loadGis(): Promise<Gis> {
  gisLoading ??= new Promise((resolve, reject) => {
    const w = window as Window & { google?: Gis };
    if (w.google?.accounts?.oauth2) return resolve(w.google);
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = () => resolve(w.google!);
    s.onerror = () => {
      gisLoading = null;
      reject(new Error('Could not reach Google sign-in. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return gisLoading;
}

function requestToken(gis: Gis, hint?: string): Promise<{ token: string; expiresIn: number }> {
  return new Promise((resolve, reject) => {
    const client = gis.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || 'Google sign-in was cancelled.'));
        if (!r.scope?.includes('drive.file'))
          return reject(new Error('LifeShelf needs permission to save its own files in your Drive. Sign in again and allow it.'));
        resolve({ token: r.access_token, expiresIn: Number(r.expires_in) || 3600 });
      },
      error_callback: (e) =>
        reject(new Error(e.type === 'popup_closed' ? 'Google sign-in was closed before finishing.' : e.message || 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: hint ? '' : 'consent', login_hint: hint });
  });
}

async function fetchProfile(token: string): Promise<Profile> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Could not read your Google profile.');
  const p = (await res.json()) as { sub: string; email: string; name?: string; picture?: string };
  return { uid: p.sub, email: p.email, name: p.name, picture: p.picture };
}

function commit({ profile, token, expiresIn }: Pending) {
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + expiresIn * 1000 - EXPIRY_MARGIN_MS }));
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  emit({ user: profile, hasToken: true, mismatch: null });
}

/**
 * Signs in (or reconnects Drive). Must run from a click: Google opens a popup.
 * Local data belongs to the first account that signs in on this device; another account is held back until the
 * person chooses what to do, so nothing of one account is ever written to another account's Drive.
 */
export async function googleSignIn(): Promise<Profile> {
  if (!CLIENT_ID) throw new Error('Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID.');
  const gis = await loadGis();
  const { token, expiresIn } = await requestToken(gis, state.user?.email);
  const profile = await fetchProfile(token);
  const settings = await db.settings.get(1);
  if (settings?.ownerUid && settings.ownerUid !== profile.uid) {
    pending = { profile, token, expiresIn };
    emit({ mismatch: { ownerEmail: settings.ownerEmail ?? 'another account', newEmail: profile.email } });
    throw new AccountMismatchError();
  }
  if (!settings?.ownerUid) await claimDevice(profile);
  commit({ profile, token, expiresIn });
  return profile;
}

const claimDevice = async (p: Profile) =>
  db.settings.put({ ...(await getSettingsRow()), ownerUid: p.uid, ownerEmail: p.email });
const getSettingsRow = async () => (await db.settings.get(1)) ?? (await seedDefaults(), (await db.settings.get(1))!);

/** Empty message: the account switch dialog explains the situation, so callers' error toasts stay silent. */
class AccountMismatchError extends Error {
  constructor() {
    super('');
  }
}

/** Keeps the other account's data: drops the new sign-in. */
export function cancelAccountSwitch() {
  pending = null;
  emit({ mismatch: null });
}

/** Erases this device's data, then continues as the account that just signed in. */
export async function switchAccountAndErase() {
  if (!pending) return;
  const next = pending;
  pending = null;
  await eraseLocalData();
  await claimDevice(next.profile);
  commit(next);
}

/** Cached Drive token, or null when the user needs to reconnect. Never opens a popup. */
export function getAccessToken(): string | null {
  if (state.mismatch) return null;
  const token = readToken();
  if (!token && state.hasToken) emit({ hasToken: false });
  return token;
}

export function invalidateAccessToken() {
  sessionStorage.removeItem(TOKEN_KEY);
  emit({ hasToken: false });
}

/** Forgets this session's token. Google access isn't revoked, so LifeShelf keeps access to its own Drive files. */
export function logout() {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PROFILE_KEY);
  emit({ user: null, hasToken: false, mismatch: null });
}

/** Clears every record, file and setting stored by this browser. Drive is untouched. */
async function eraseLocalData() {
  await db.transaction('rw', [db.products, db.categories, db.settings, db.pendingUploads, db.items], async () => {
    await Promise.all([db.products.clear(), db.categories.clear(), db.settings.clear(), db.pendingUploads.clear(), db.items.clear()]);
    await seedDefaults();
  });
  for (const key of Object.keys(localStorage)) if (key.startsWith('mw.') && key !== 'mw.theme') localStorage.removeItem(key);
  if ('caches' in window) for (const key of await caches.keys()) await caches.delete(key);
}

/** For shared computers: sign out and leave nothing behind. */
export async function signOutAndErase() {
  logout();
  await eraseLocalData();
}
