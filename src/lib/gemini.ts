'use client';

import { useSyncExternalStore } from 'react';

export const KEY_URL = 'https://aistudio.google.com/apikey';
export const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-flash-latest'];
const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TIMEOUT_MS = 45_000;
const STORAGE_KEY = 'mw.geminiKey';
const NEW_KEY = 'Create a new key in Google AI Studio and add it in Settings → Bill scanning.';

export class GeminiError extends Error {
  constructor(
    public title: string,
    message: string,
    public kind: 'key' | 'quota' | 'network' | 'server' | 'reply' = 'server',
  ) {
    super(message);
  }
}

/* ---------- Key storage (this browser only, never backed up) ---------- */

const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

export function saveGeminiKey(key: string | null) {
  if (key) localStorage.setItem(STORAGE_KEY, key.trim());
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((l) => l());
}

export const getGeminiKey = read;

export const useGeminiKey = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      window.addEventListener('storage', l);
      return () => {
        listeners.delete(l);
        window.removeEventListener('storage', l);
      };
    },
    read,
    () => null,
  );

export const maskKey = (k: string) => `${k.slice(0, 6)}••••${k.slice(-4)}`;

/* ---------- Validation and errors ---------- */

export function keyProblem(raw: string): string | undefined {
  const k = raw.trim();
  if (!k) return 'Paste your API key.';
  if (/\s/.test(k) || /["'`]/.test(k)) return 'The key contains spaces or quotes. Copy it again from Google AI Studio.';
  if (!/^[\w.-]+$/.test(k)) return 'The key contains characters an API key never has. Copy it again from Google AI Studio.';
  if (!k.startsWith('AQ.') && !k.startsWith('AIza')) return 'That doesn’t look like a Gemini API key. Keys from Google AI Studio start with “AQ.”';
  if (k.length < 30) return 'The key looks cut off. Copy the whole key from Google AI Studio.';
}

interface ApiErrorBody {
  error?: { code?: number; status?: string; message?: string; details?: { reason?: string; violations?: { quotaId?: string }[] }[] };
}

export function explainError(status: number, body: string, key = ''): GeminiError {
  let e: ApiErrorBody['error'] = {};
  try {
    e = (JSON.parse(body) as ApiErrorBody).error ?? {};
  } catch {}
  const msg = e.message ?? '';
  const reasons = (e.details ?? []).map((d) => d.reason ?? '');
  const quotaIds = (e.details ?? []).flatMap((d) => d.violations ?? []).map((v) => v.quotaId ?? '');
  const has = (re: RegExp) => re.test(msg) || reasons.some((r) => re.test(r));
  const oldKey = key.startsWith('AIza') ? ' Keys starting with “AIza” are an older type Google is retiring.' : '';

  if (has(/expired/i)) return new GeminiError('API key expired', `Your Gemini API key has expired. ${NEW_KEY}`, 'key');
  if (has(/leaked/i)) return new GeminiError('API key blocked', `Google blocked this key because it was reported as leaked. ${NEW_KEY}`, 'key');
  if (status === 401 || has(/API_KEY_INVALID|api key not valid|invalid api key|API_KEY_.*INVALID/i))
    return new GeminiError('Invalid API key', `Google didn’t accept this key. Check it was copied completely.${oldKey} ${NEW_KEY}`, 'key');
  if (status === 429) {
    if (quotaIds.some((q) => /PerDay/i.test(q)) || /per day|daily/i.test(msg))
      return new GeminiError(
        'Daily limit reached',
        'You’ve used today’s free Gemini limit. It resets at midnight US Pacific time (about 12:30 PM IST). You can still enter details by hand.',
        'quota',
      );
    if (quotaIds.some((q) => /PerMinute/i.test(q)) || /per minute/i.test(msg))
      return new GeminiError('Too many requests', 'Too many scans in a short time. Wait a minute and try again.', 'quota');
    return new GeminiError('Usage limit reached', 'This key has run out of Gemini usage. Check your plan and limits in Google AI Studio.', 'quota');
  }
  if (status === 403 || e.status === 'PERMISSION_DENIED')
    return new GeminiError('Key not allowed', `This key isn’t allowed to use the Gemini API.${oldKey} ${NEW_KEY}`, 'key');
  if (e.status === 'FAILED_PRECONDITION' || /location is not supported|not available in your country/i.test(msg))
    return new GeminiError('Not available', 'Gemini’s free tier isn’t available for this key’s region. Enable billing on the key’s Google project to use it.', 'key');
  if (status === 404) return new GeminiError('Model unavailable', 'The Gemini model LifeShelf uses isn’t available. Reload the app to get the latest version.');
  if (status >= 500) return new GeminiError('Gemini is busy', 'Google’s servers are busy right now. Try again in a moment.');
  return new GeminiError('Scan failed', `Gemini returned an error (${status}${msg ? `: ${msg}` : ''}).`);
}

/* ---------- Requests ---------- */

async function call(path: string, key: string, init: RequestInit = {}): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(API + path, { ...init, signal: ctrl.signal, headers: { 'x-goog-api-key': key.trim(), 'Content-Type': 'application/json' } });
    } catch {
      throw ctrl.signal.aborted
        ? new GeminiError('Took too long', 'Gemini didn’t answer in time. Check your connection and try again.', 'network')
        : new GeminiError('No internet', 'Couldn’t reach Gemini. Check your internet connection and try again.', 'network');
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) return res.json();
    if (res.status >= 500 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    throw explainError(res.status, await res.text(), key);
  }
}

async function withModel<T>(fn: (model: string) => Promise<T>): Promise<T> {
  for (const m of MODELS) {
    try {
      return await fn(m);
    } catch (e) {
      if (!(e instanceof GeminiError && e.title === 'Model unavailable') || m === MODELS[MODELS.length - 1]) throw e;
    }
  }
  throw new Error('unreachable');
}

export const verifyKey = async (key: string) => {
  await withModel((m) => call(m, key));
};

export async function generateJson(key: string, parts: unknown[], schema: object): Promise<unknown> {
  const body = JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema } });
  const reply = (await withModel((m) => call(`${m}:generateContent`, key, { method: 'POST', body }))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  };
  const text = reply?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
  if (reply?.promptFeedback?.blockReason || !text) throw new GeminiError('Couldn’t read the bill', 'Gemini returned nothing for this file. Try a sharper, well-lit photo.', 'reply');
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('Couldn’t read the bill', 'Gemini’s answer was incomplete. Try again.', 'reply');
  }
}
