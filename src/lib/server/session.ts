// Sealed Google refresh tokens live in an httpOnly cookie, so Drive stays connected without a database.
const enc = new TextEncoder();
const dec = new TextDecoder();

export const SESSION_COOKIE = 'ls_session';
export const STATE_COOKIE = 'ls_oauth';

export interface Session {
  refreshToken: string;
  sub: string;
}

async function key(secret: string) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lifeshelf'), info: enc.encode('session-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const toB64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');

export async function seal(session: Session, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), enc.encode(JSON.stringify(session))));
  return `${toB64(iv)}.${toB64(ct)}`;
}

export async function unseal(value: string | undefined, secret: string): Promise<Session | null> {
  const [iv, ct] = value?.split('.') ?? [];
  if (!iv || !ct) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv, 'base64url') }, await key(secret), Buffer.from(ct, 'base64url'));
    const s = JSON.parse(dec.decode(plain)) as Session;
    return typeof s.refreshToken === 'string' && typeof s.sub === 'string' ? s : null;
  } catch {
    return null;
  }
}

/** Only same-site paths, so the sign-in return can't be turned into an open redirect. */
export const safeReturn = (path: string | null | undefined) => (path && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\') ? path : '/');

export function readCookie(req: Request, name: string) {
  for (const part of req.headers.get('cookie')?.split(';') ?? []) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
}

export function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${encodeURIComponent(value)}; Path=/api/auth; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
}

export const authConfig = () => {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && secret ? { clientId, secret } : null;
};

export const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file';
export const redirectUri = (req: Request) => `${new URL(req.url).origin}/api/auth/callback`;
