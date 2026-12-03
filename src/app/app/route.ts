import { NextRequest, NextResponse } from 'next/server';
import { platformFromUserAgent, storeUrlFor } from '@/lib/appStore';

/**
 * GET /app: the one link for the NikFoods app (the QR code in the "Get the app" popup points here).
 * An iPhone goes to the App Store, an Android phone to Google Play; a computer goes to the home page with the popup open.
 */
export function GET(request: NextRequest) {
  const store = storeUrlFor(platformFromUserAgent(request.headers.get('user-agent')));
  if (store) return NextResponse.redirect(store, 302);
  const home = new URL('/', request.url);
  home.searchParams.set('getapp', '1');
  return NextResponse.redirect(home, 302);
}
