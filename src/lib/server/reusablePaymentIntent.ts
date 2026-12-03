import type Stripe from 'stripe';
import { db } from '@/lib/server/db';

/**
 * Checkout prepares a Stripe payment as soon as the page opens (to show the card form). A customer who comes back, reloads, or whose page
 * asked twice at once used to get a NEW payment each time, and every one they did not pay stayed in Stripe as "Incomplete". Instead the
 * customer's own open payment from the last day is reused (its amount is updated), so a checkout leaves at most one unpaid payment behind.
 */

export const REUSE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The parts of a Stripe payment the reuse rule looks at. */
export interface IntentFacts {
  status: string;
  created: number; // seconds
  metadata?: Record<string, string> | null;
}

/**
 * A payment may be reused for this customer only when: it is still waiting for a card (nothing was tried that is pending),
 * it was prepared by checkout for this same customer, no order was made from it yet, and it is less than a day old.
 */
export function canReuseIntent(pi: IntentFacts, userId: string, nowMs: number = Date.now()): boolean {
  if (pi.status !== 'requires_payment_method') return false;
  const meta = pi.metadata ?? {};
  if (meta.userId !== userId) return false;
  if (meta.checkoutDraft !== 'true') return false;
  if (meta.orderId) return false;
  const ageMs = nowMs - pi.created * 1000;
  return ageMs >= 0 && ageMs < REUSE_WINDOW_MS;
}

const LOOKUP_TIMEOUT_MS = 2500;

/**
 * The id of an open checkout payment this customer can use again, or null (then checkout makes a new one as before).
 * Same channel only (the app and the website each keep their own). Never throws: any problem means "make a new one".
 */
export async function findReusablePaymentIntent(stripe: Stripe, userId: string, channel: 'web' | 'mobile'): Promise<string | null> {
  const work = async (): Promise<string | null> => {
    const drafts = await db.getCollectionForOperations<{ paymentIntentId: string; channel?: string }>('checkoutDrafts');
    const since = new Date(Date.now() - REUSE_WINDOW_MS);
    const channelFilter = channel === 'mobile' ? { channel: 'mobile' } : { channel: { $ne: 'mobile' } };
    const candidates = await drafts
      .find(
        { userId, status: 'open', source: 'checkout', orderId: { $exists: false }, lastActivityAt: { $gte: since }, ...channelFilter } as never,
        { projection: { paymentIntentId: 1 }, sort: { lastActivityAt: -1 }, limit: 3 }
      )
      .toArray();
    if (candidates.length === 0) return null;
    const orders = await db.getCollectionForOperations<{ stripePaymentIntentId?: string }>('orders');
    for (const c of candidates) {
      if (!c.paymentIntentId) continue;
      // an order already points at it (a pay attempt was made): never reuse
      const used = await orders.findOne({ stripePaymentIntentId: c.paymentIntentId } as never, { projection: { _id: 1 } });
      if (used) continue;
      const pi = await stripe.paymentIntents.retrieve(c.paymentIntentId);
      if (canReuseIntent(pi, userId)) return pi.id;
    }
    return null;
  };
  try {
    return await Promise.race([work(), new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS))]);
  } catch (error) {
    console.warn('[payment-intent] could not look for a reusable payment', error instanceof Error ? error.message : error);
    return null;
  }
}
