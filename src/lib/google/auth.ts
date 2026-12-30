'use client';

import { useSyncExternalStore } from 'react';
import { db, seedDefaults } from '@/lib/db';
import { coversEarlier, coversHidden, SCOPES } from '@/lib/google/scopes';

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const TOKEN_KEY = 'mw.token';
const PROFILE_KEY = 'mw.profile';
// Set while this browser holds a server session (refresh token cookie), so Drive counts as connected offline too.
const LINKED_KEY = 'mw.linked';
// Leave a margin so a request never starts with a token about to expire.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

interface Profile {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

/** `earlier`: Google also allowed reading the visible folder used by earlier versions. */
type Token = { token: string; expiresIn: number; earlier: boolean };
type Pending = Token & { profile: Profile };

type AuthState = {
  ready: boolean;
  user: Profile | null;
  hasToken: boolean;
  /** Set when a different Google account signs in on a device holding another account's data. */
  mismatch: { ownerEmail: string; newEmail: string } | null;
};

let state: AuthState = { ready: false, user: null, hasToken: false, mismatch: null };
let pending: Pending | null = null;
/** Whether the server keeps refresh tokens (GOOGLE_CLIENT_SECRET set). Without it, sign-in falls back to 1-hour tokens. */
let server: 'unknown' | 'on' | 'off' = 'unknown';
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
  const t = readJson<{ token: string; exp: number }>(localStorage, TOKEN_KEY);
  return t && Date.now() < t.exp ? t.token : null;
}

const isLinked = () => localStorage.getItem(LINKED_KEY) === '1';

let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  emit({ ready: true, user: readJson<Profile>(localStorage, PROFILE_KEY), hasToken: !!readToken() || isLinked() });
  const params = new URLSearchParams(location.search);
  const result = params.get('auth');
  if (result) {
    params.delete('auth');
    history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    void finishServerSignIn(result);
  } else void ensureAccessToken();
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

function requestToken(gis: Gis, hint?: string): Promise<Token> {
  return new Promise((resolve, reject) => {
    const client = gis.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || 'Google sign-in was cancelled.'));
        if (!coversHidden(r.scope)) return reject(new Error(SIGN_IN_ERRORS.scope));
        resolve({ token: r.access_token, expiresIn: Number(r.expires_in) || 3600, earlier: coversEarlier(r.scope) });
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

const storeToken = ({ token, expiresIn, earlier }: Token) =>
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, earlier, exp: Date.now() + expiresIn * 1000 - EXPIRY_MARGIN_MS }));

function commit({ profile, ...token }: Pending) {
  storeToken(token);
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  if (server === 'on') localStorage.setItem(LINKED_KEY, '1');
  emit({ user: profile, hasToken: true, mismatch: null });
}

/* ---------- Server session: refresh tokens kept in an httpOnly cookie ---------- */

type ServerToken = { accessToken: string; expiresIn: number; sub: string; earlier: boolean };
const tokenOf = (t: ServerToken): Token => ({ token: t.accessToken, expiresIn: t.expiresIn, earlier: t.earlier });

/** null: signed out on the server, or it isn't configured. Throws when the server can't be reached. */
async function fetchServerToken(): Promise<ServerToken | null> {
  const res = await fetch('/api/auth/token', { method: 'POST' });
  if (res.status === 501) {
    server = 'off';
    return null;
  }
  server = 'on';
  if (res.status === 401) return null;
  if (!res.ok) throw new Error('Google sign-in is unavailable right now.');
  return (await res.json()) as ServerToken;
}

function unlink() {
  localStorage.removeItem(LINKED_KEY);
  localStorage.removeItem(TOKEN_KEY);
  if (state.hasToken) emit({ hasToken: false });
}

const endServerSession = () => {
  unlink();
  return fetch('/api/auth/logout', { method: 'POST' }).then(() => undefined, () => undefined);
};

let refreshing: Promise<string | null> | null = null;

/** A valid Drive token, refreshed through the server when needed. null means the user has to sign in again. */
export function ensureAccessToken(): Promise<string | null> {
  if (state.mismatch) return Promise.resolve(null);
  const cached = readToken();
  if (cached) return Promise.resolve(cached);
  if (server === 'off') return Promise.resolve((unlink(), null));
  refreshing ??= (async () => {
    try {
      const t = await fetchServerToken();
      // A session for another account than the one this device belongs to is never used.
      const owner = state.user?.uid ?? (await db.settings.get(1))?.ownerUid;
      if (!t || (owner && t.sub !== owner)) {
        if (t) await endServerSession();
        else unlink();
        return null;
      }
      storeToken(tokenOf(t));
      localStorage.setItem(LINKED_KEY, '1');
      if (!state.hasToken) emit({ hasToken: true });
      return t.accessToken;
    } catch {
      return null;
    }
  })().finally(() => (refreshing = null));
  return refreshing;
}

const SIGN_IN_ERRORS: Record<string, string> = {
  cancelled: 'Google sign-in was cancelled.',
  scope: 'LifeShelf needs permission to keep its files in a hidden folder in your Drive. Sign in again and allow it.',
  unavailable: 'Google sign-in is not configured on the server.',
  failed: 'Google sign-in failed. Try again.',
};

/** Back from Google's sign-in page: load the new session and run the same account checks as a popup sign-in. */
async function finishServerSignIn(result: string) {
  const { toast } = await import('@/components/ui/overlay');
  if (result !== 'ok') return toast(SIGN_IN_ERRORS[result] ?? SIGN_IN_ERRORS.failed, 'error');
  try {
    const t = await fetchServerToken();
    if (!t) throw new Error(SIGN_IN_ERRORS.failed);
    await adopt({ profile: await fetchProfile(t.accessToken), ...tokenOf(t) });
    toast('Google Drive connected');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}

async function adopt(next: Pending) {
  const settings = await db.settings.get(1);
  if (settings?.ownerUid && settings.ownerUid !== next.profile.uid) {
    pending = next;
    emit({ mismatch: { ownerEmail: settings.ownerEmail ?? 'another account', newEmail: next.profile.email } });
    throw new AccountMismatchError();
  }
  if (!settings?.ownerUid) await claimDevice(next.profile);
  commit(next);
}

/**
 * Signs in (or reconnects Drive). Must run from a click. With the server configured this leaves for Google's
 * sign-in page and comes back to the same page; otherwise Google opens a popup for a 1-hour token.
 * Local data belongs to the first account that signs in on this device; another account is held back until the
 * person chooses what to do, so nothing of one account is ever written to another account's Drive.
 */
export async function googleSignIn(): Promise<Profile> {
  if (!CLIENT_ID) throw new Error('Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID.');
  if (server === 'unknown') await fetchServerToken().catch(() => undefined);
  if (server === 'on') {
    const hint = state.user?.email ? `&hint=${encodeURIComponent(state.user.email)}` : '';
    location.assign(new URL(`/api/auth/start?return=${encodeURIComponent(location.pathname + location.search)}${hint}`, location.origin));
    return new Promise(() => undefined);
  }
  const gis = await loadGis();
  const token = await requestToken(gis, state.user?.email);
  const profile = await fetchProfile(token.token);
  await adopt({ profile, ...token });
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
  void endServerSession();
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

/** Whether Drive calls can go ahead without asking the user to sign in. */
export function hasDriveAccess(): boolean {
  if (state.mismatch) return false;
  if (readToken() || isLinked()) return true;
  if (state.hasToken) emit({ hasToken: false });
  return false;
}

/** Whether files in the visible folder of earlier versions can be read, so they can be copied. */
export const canReadEarlierFiles = () => !!readJson<{ earlier?: boolean }>(localStorage, TOKEN_KEY)?.earlier;

/** Drops a token Google rejected. A server session stays, so the next call refreshes it. */
export function invalidateAccessToken() {
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ exp: 0, earlier: canReadEarlierFiles() }));
  if (!isLinked()) emit({ hasToken: false });
}

/** Forgets this browser's session. Google access isn't revoked, so LifeShelf keeps access to its own Drive files. */
export function logout() {
  void endServerSession();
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
