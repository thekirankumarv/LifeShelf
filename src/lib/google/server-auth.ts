import 'server-only';

interface VerifiedUser {
  uid: string;
  email?: string;
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const verified = new Map<string, { user: VerifiedUser; until: number }>();

/**
 * Verifies a Google access token from the Authorization header with Google's tokeninfo endpoint.
 * The token must have been issued to this app's client ID, so tokens minted for other sites are rejected.
 */
export async function verifyRequest(req: Request): Promise<VerifiedUser | null> {
  const token = req.headers.get('authorization')?.match(/^Bearer ([\w.\-~+/]+=*)$/)?.[1];
  if (!token || !CLIENT_ID) return null;

  const cached = verified.get(token);
  if (cached && cached.until > Date.now()) return cached.user;

  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const info = (await res.json()) as { aud?: string; azp?: string; sub?: string; email?: string; expires_in?: string };
    if ((info.aud !== CLIENT_ID && info.azp !== CLIENT_ID) || !info.sub) return null;
    const user = { uid: info.sub, email: info.email };
    const ttl = Math.min(Number(info.expires_in) || 0, 300) * 1000;
    if (verified.size > 5000) verified.clear();
    verified.set(token, { user, until: Date.now() + ttl });
    return user;
  } catch {
    return null;
  }
}

const hits = new Map<string, number[]>();

/**
 * Sliding-window limit per key. In-memory, so each server instance counts separately.
 * A shared store (e.g. Upstash free tier) would make the limit global if abuse spreads across instances.
 */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10000) hits.clear();
  return true;
}
