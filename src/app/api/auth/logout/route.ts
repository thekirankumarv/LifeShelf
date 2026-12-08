import { cookie, SESSION_COOKIE } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

export const POST = () => new Response(null, { status: 204, headers: { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) } });
