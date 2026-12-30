import { SCOPES } from '@/lib/google/scopes';
import { authConfig, cookie, redirectUri, safeReturn, STATE_COOKIE } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  const config = authConfig();
  const url = new URL(req.url);
  const back = safeReturn(url.searchParams.get('return'));
  if (!config) return Response.redirect(new URL(`${back}${back.includes('?') ? '&' : '?'}auth=unavailable`, url), 303);
  const state = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    // Google only returns a refresh token on consent, and a new device needs one even if the account agreed before.
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    ...(url.searchParams.get('hint') ? { login_hint: url.searchParams.get('hint')! } : {}),
  }).toString();
  return new Response(null, {
    status: 303,
    headers: { Location: google.toString(), 'Set-Cookie': cookie(STATE_COOKIE, JSON.stringify({ state, back }), 600) },
  });
}
