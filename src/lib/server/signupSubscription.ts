import { db } from '@/lib/server/db';

/**
 * Every new account gets the menu and marketing emails (the Terms, section 12: creating an account means agreeing to them; the
 * sign-up form no longer has a checkbox). Someone who already has a subscription record for this email, active or not, is left as
 * they are, so an earlier unsubscribe is never undone. Marketing sends also skip every address on the unsubscribe list.
 * Never fails the sign-up.
 */
export async function subscribeNewAccount(email: string, userId: string): Promise<void> {
  try {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return;
    const subs = await db.getCollectionForOperations<Record<string, unknown>>('menu_subscriptions');
    if (await subs.findOne({ email: normalized } as never, { projection: { _id: 1 } })) return;
    const now = new Date();
    await subs.insertOne({ email: normalized, userId, subscribedAt: now, consentGiven: true, isActive: true, source: 'signup', createdAt: now, updatedAt: now } as never);
  } catch (error) {
    console.error('[signup] could not add the new account to menu emails', error instanceof Error ? error.message : error);
  }
}
