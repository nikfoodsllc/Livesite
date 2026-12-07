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

/**
 * Which apps the "Get the app" popup, the /app link, the footer button and the app badges in our emails offer, on every site (live
 * and dev alike, so dev shows exactly what ships). Android is on since the app went live on Google Play.
 */
export const APP_PROMO_STORES = { ios: true, android: true } as const;

/** The store page for this phone, or null when there is none to offer (a computer, or a store that is switched off). */
export function storeUrlFor(platform: AppPlatform): string | null {
  if (platform === 'ios' && APP_PROMO_STORES.ios) return APP_STORE_URL;
  if (platform === 'android' && APP_PROMO_STORES.android) return PLAY_STORE_URL;
  return null;
}
