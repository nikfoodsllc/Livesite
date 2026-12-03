/** The real NikFoods app on the App Store. */
export const APP_STORE_URL = 'https://apps.apple.com/us/app/id6767141830';

/** The real NikFoods app on Google Play. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.nikfoods.mobile';

/** One link for both apps (the QR code points here): sends a phone to its own store. */
export const APP_LINK_PATH = '/app';

export type AppPlatform = 'ios' | 'android' | 'other';

/** iPhone / iPad (also iPadOS that reports itself as a Mac with touch is treated as other: the QR or both badges still work there). */
export function platformFromUserAgent(ua: string | null | undefined): AppPlatform {
  const s = ua ?? '';
  if (/android/i.test(s)) return 'android';
  if (/iphone|ipad|ipod/i.test(s)) return 'ios';
  return 'other';
}

export function storeUrlFor(platform: AppPlatform): string | null {
  return platform === 'ios' ? APP_STORE_URL : platform === 'android' ? PLAY_STORE_URL : null;
}

/**
 * The "Get the app" popup is on staging only until the Android app is live on Google Play: flip this to true to show it on
 * www.nikfoods.com as well. The dev site (and local runs) always show it.
 */
export const APP_PROMO_ON_LIVE_SITE = false;

export function appPromoEnabledForHost(hostname: string): boolean {
  if (APP_PROMO_ON_LIVE_SITE) return true;
  // off on the live addresses only; on everywhere else (livesite-dev, previews, local runs)
  return !['www.nikfoods.com', 'nikfoods.com', 'livesite-smoky.vercel.app'].includes(hostname);
}
