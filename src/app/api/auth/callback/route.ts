import { coversHidden } from '@/lib/google/scopes';
import { authConfig, cookie, readCookie, redirectUri, safeReturn, seal, SESSION_COOKIE, STATE_COOKIE } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

const YEAR = 60 * 60 * 24 * 365;

export async function GET(req: Request) {
  const url = new URL(req.url);
  let saved: { state?: string; back?: string } = {};
  try {
    saved = JSON.parse(readCookie(req, STATE_COOKIE) ?? '{}');
  } catch {}
  const back = safeReturn(saved.back);
  const done = (result: string, session?: string) => {
    const headers = new Headers({ Location: new URL(`${back}${back.includes('?') ? '&' : '?'}auth=${result}`, url).toString() });
    headers.append('Set-Cookie', cookie(STATE_COOKIE, '', 0));
    if (session) headers.append('Set-Cookie', cookie(SESSION_COOKIE, session, YEAR));
    return new Response(null, { status: 303, headers });
  };

  const config = authConfig();
  const code = url.searchParams.get('code');
  if (!config) return done('unavailable');
  if (url.searchParams.get('error')) return done('cancelled');
  if (!code || !saved.state || url.searchParams.get('state') !== saved.state) return done('failed');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.secret, redirect_uri: redirectUri(req), grant_type: 'authorization_code' }),
  });
  const t = (await res.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; scope?: string };
  if (!res.ok || !t.refresh_token || !t.id_token) return done('failed');
  if (!coversHidden(t.scope)) return done('scope');
  // The id token comes straight from Google over TLS, so its claims can be read without checking the signature.
  const { sub } = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString()) as { sub: string };
  return done('ok', await seal({ refreshToken: t.refresh_token, sub }, config.secret));
}
