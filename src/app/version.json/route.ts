// Build id of the live deploy; open apps compare it with their own to pick up updates.
export const dynamic = 'force-static';

export const GET = () => Response.json({ build: process.env.NEXT_PUBLIC_BUILD_ID });
