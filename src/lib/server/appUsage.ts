import { db } from '@/lib/server/db';

/** "Has the app": the customer opened the app signed in, or ordered in it, within this many days (someone who deleted it long ago may see the offer again). */
export const APP_USAGE_DAYS = 60;

/**
 * Whether this account has used the mobile app lately. A website cannot see the apps on a phone, so this only knows about
 * signed-in use: app opens (appActivity, written each time the app opens signed in) and orders placed in the app (channel 'mobile').
 */
export async function usesAppRecently(userId: string, days = APP_USAGE_DAYS, now = new Date()): Promise<boolean> {
  if (!userId) return false;
  const since = new Date(now.getTime() - days * 864e5);
  const activity = await db.getCollectionForOperations<Record<string, unknown>>('appActivity');
  if (await activity.findOne({ userId, lastAt: { $gte: since } } as never, { projection: { _id: 1 } })) return true;
  const orders = await db.getCollectionForOperations<Record<string, unknown>>('orders');
  return Boolean(await orders.findOne({ user: userId, channel: 'mobile', createdAt: { $gte: since } } as never, { projection: { _id: 1 } }));
}
