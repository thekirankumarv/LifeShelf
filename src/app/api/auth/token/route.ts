import { coversEarlier, coversHidden } from '@/lib/google/scopes';
import { authConfig, cookie, readCookie, SESSION_COOKIE, unseal } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

/** Fresh Drive access token from the sealed refresh token. 501: not configured, 401: not signed in on this browser. */
export async function POST(req: Request) {
  const config = authConfig();
  if (!config) return Response.json({ error: 'unavailable' }, { status: 501, headers: noStore });
  const session = await unseal(readCookie(req, SESSION_COOKIE), config.secret);
  if (!session) return Response.json({ error: 'signed-out' }, { status: 401, headers: noStore });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ refresh_token: session.refreshToken, client_id: config.clientId, client_secret: config.secret, grant_type: 'refresh_token' }),
  });
  const t = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string; error?: string };
  if (t.error === 'invalid_grant')
    return Response.json({ error: 'signed-out' }, { status: 401, headers: { ...noStore, 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) } });
  if (!res.ok || !t.access_token) return Response.json({ error: 'google' }, { status: 502, headers: noStore });
  // Sign-ins from before the hidden folder don't cover it. The session is kept: nothing was revoked.
  if (t.scope && !coversHidden(t.scope)) return Response.json({ error: 'scope' }, { status: 401, headers: noStore });
  return Response.json({ accessToken: t.access_token, expiresIn: t.expires_in ?? 3600, sub: session.sub, earlier: !t.scope || coversEarlier(t.scope) }, { headers: noStore });
}
