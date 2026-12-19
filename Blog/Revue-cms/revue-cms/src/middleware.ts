import { type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  // Only the signed-in area needs a session. The public blog, feeds and cron routes skip the
  // middleware, so visitors and crawlers never trigger a session check.
  matcher: ['/cms', '/cms/:path*', '/login'],
};
