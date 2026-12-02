import Stripe from 'stripe';
import { db } from '@/lib/server/db';
import { restoreOrderCredit } from '@/lib/server/storeCredit';

/** How far back a customer's earlier, never-paid checkout is closed when they place a new order. */
export const PENDING_REPLACED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

interface PendingRow {
  orderId: string;
  stripePaymentIntentId?: string;
}

/**
 * Which earlier orders a newly paid order replaces: the same customer's own checkouts (not admin-entered orders) that are
 * still pending and unpaid, started in the 7 days before the new order. Pure, so it can be checked without a database.
 */
export function replacedPendingFilter(order: { orderId: string; user?: string; createdAt?: Date | string }, now: Date = new Date()) {
  const placed = order.createdAt ? new Date(order.createdAt) : now;
  const at = Number.isNaN(placed.getTime()) ? now : placed;
  return {
    user: String(order.user),
    orderId: { $ne: order.orderId },
    status: 'pending',
    paymentStatus: { $nin: ['paid', 'refunded', 'partially_refunded'] },
    source: { $ne: 'admin' },
    createdAt: { $gte: new Date(at.getTime() - PENDING_REPLACED_WINDOW_MS), $lt: at },
  };
}

function stripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { apiVersion: '2025-10-29.clover' });
}

/**
 * A customer's new order went through (paid by card or store credit): their earlier checkouts from the last 7 days that were
 * never paid change from Pending to Cancelled. Each one's card payment is closed in Stripe first so it can never be paid
 * later; a payment that already went through or is still processing is left alone. Store credit an old checkout was holding
 * goes back to the customer. Safe to run twice (both Stripe success events call it). Never throws.
 */
export async function closeReplacedPendingOrders(order: { orderId: string; user?: string; createdAt?: Date | string; source?: string }): Promise<number> {
  if (!order.user || order.source === 'admin') return 0;
  try {
    const found = await db.read<PendingRow>('orders', replacedPendingFilter(order) as never, {
      limit: 20,
      projection: { orderId: 1, stripePaymentIntentId: 1 },
    });
    const rows = found.success && found.data ? found.data : [];
    if (rows.length === 0) return 0;
    const stripe = stripeClient();
    let closed = 0;
    for (const row of rows) {
      try {
        if (row.stripePaymentIntentId) {
          if (!stripe) continue; // cannot check the card payment: leave the order as it is
          const pi = await stripe.paymentIntents.retrieve(row.stripePaymentIntentId);
          if (pi.status === 'succeeded' || pi.status === 'processing') continue;
          if (pi.status !== 'canceled') await stripe.paymentIntents.cancel(pi.id);
        }
        const updated = await db.updateOne(
          'orders',
          { orderId: row.orderId, status: 'pending', paymentStatus: { $nin: ['paid', 'refunded', 'partially_refunded'] } } as never,
          {
            $set: {
              status: 'cancelled',
              paymentStatus: 'failed',
              cancelledReason: 'replaced_by_new_order',
              replacedByOrderId: order.orderId,
              cancelledAt: new Date(),
              updatedAt: new Date(),
            },
          } as never
        );
        if (!updated.success || !updated.modifiedCount) continue; // already changed by someone else
        await restoreOrderCredit(row.orderId, 'The customer placed a new order');
        closed += 1;
        console.log(`[pending-cleanup] ${row.orderId} cancelled: replaced by ${order.orderId}`);
      } catch (error) {
        console.error('[pending-cleanup] could not close an earlier pending order', { orderId: row.orderId, message: error instanceof Error ? error.message : String(error) });
      }
    }
    return closed;
  } catch (error) {
    console.error('[pending-cleanup] lookup failed', { orderId: order.orderId, message: error instanceof Error ? error.message : String(error) });
    return 0;
  }
}
