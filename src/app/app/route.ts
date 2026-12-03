import { NextRequest, NextResponse } from 'next/server';
import { platformFromUserAgent, storeUrlFor } from '@/lib/appStore';

/**
 * GET /app: the one link for the NikFoods app (the QR code in the "Get the app" popup points here).
 * An iPhone goes to the App Store, an Android phone to Google Play (to the website while the Android app is switched off,
 * see APP_PROMO_STORES); a computer goes to the home page with the popup open.
 */
export function GET(request: NextRequest) {
  const platform = platformFromUserAgent(request.headers.get('user-agent'));
  const store = storeUrlFor(platform);
  if (store) return NextResponse.redirect(store, 302);
  // a phone whose app is not offered yet (Android until it is on Google Play) gets the website
  if (platform !== 'other') return NextResponse.redirect(new URL('/', request.url), 302);
  const home = new URL('/', request.url);
  home.searchParams.set('getapp', '1');
  return NextResponse.redirect(home, 302);
}
