import type Stripe from 'stripe';
import { db } from '@/lib/server/db';

/**
 * A successful card payment that no order points at ("orphan" payment).
 *
 * The app could set up two payments at the same moment: the order saved one, the payment screen charged the other (Dec 2026, a customer paid and
 * the order stayed unpaid). The payment carries the customer and a summary of the cart (metadata written by the payment route), so the webhook can
 * find the unpaid order it was meant for and link it: the order then goes through the normal paid steps (confirmation email, OptimoRoute, fee).
 *
 * An order is only linked when everything agrees: same customer, still unpaid, the amount the card was asked for, the same delivery dates and
 * item count, and created within two days before the payment went through. When several unpaid orders match (the customer tried twice with the same cart), the
 * newest one created before the payment is used: they hold the same cart.
 */

const UNPAID_STATUSES = ['pending', 'cancelled'];
const UNPAID_PAYMENTS = ['unpaid', 'failed'];
const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

export interface OrphanCandidate {
  orderId: string;
  user?: string;
  status?: string;
  paymentStatus?: string;
  totalPaid?: number;
  storeCreditUsed?: number;
  createdAt?: Date | string;
  stripePaymentIntentId?: string;
  items?: Array<{ deliveryDate?: unknown; actualDeliveryDate?: unknown; items?: Array<{ quantity?: number }> }>;
}

export interface OrphanPayment {
  id: string;
  /** cents the card was charged */
  amount: number;
  /** seconds (Stripe's created) */
  created: number;
  /** ms: when the payment went through (the webhook's time); the order must exist by then */
  paidAt?: number;
  metadata?: Record<string, string> | null;
}

const dayText = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));

/** The same summary the payment route writes on a draft payment: delivery dates (sorted, comma joined) and the number of items. */
export function orderSummary(order: OrphanCandidate): { dates: string; itemCount: number } {
  const days = order.items ?? [];
  const dates = Array.from(new Set(days.map((d) => dayText(d.actualDeliveryDate ?? d.deliveryDate)).filter(Boolean))).sort();
  // the payment summary is built from the cart's menu days; an order made from the same cart has the same menu dates
  const menuDates = Array.from(new Set(days.map((d) => dayText(d.deliveryDate)).filter(Boolean))).sort();
  const itemCount = days.reduce((sum, d) => sum + (d.items ?? []).reduce((s, i) => s + (Number(i.quantity) || 0), 0), 0);
  return { dates: menuDates.join(',') || dates.join(','), itemCount };
}

/** Picks the unpaid order this payment was meant for, or null when none matches safely. Pure: used by the webhook and the tests. */
export function chooseOrderForPayment(payment: OrphanPayment, candidates: OrphanCandidate[]): OrphanCandidate | null {
  const meta = payment.metadata ?? {};
  const userId = meta.userId;
  if (!userId || !(payment.amount > 0)) return null;
  const paidAt = payment.paidAt ?? payment.created * 1000;
  const matches = candidates.filter((o) => {
    if (String(o.user ?? '') !== userId) return false;
    if (!UNPAID_STATUSES.includes(String(o.status)) || !UNPAID_PAYMENTS.includes(String(o.paymentStatus))) return false;
    if (o.stripePaymentIntentId === payment.id) return false;
    const cardCents = Math.round(((Number(o.totalPaid) || 0) - (Number(o.storeCreditUsed) || 0)) * 100);
    if (cardCents !== payment.amount) return false;
    const created = new Date(o.createdAt ?? 0).getTime();
    if (!Number.isFinite(created) || created > paidAt + 60_000 || paidAt - created > MAX_AGE_MS) return false;
    const summary = orderSummary(o);
    if (meta.deliveryDates && meta.deliveryDates !== summary.dates) return false;
    if (meta.itemCount && Number(meta.itemCount) !== summary.itemCount) return false;
    return true;
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
  return matches[0];
}

/**
 * Finds and links the unpaid order of a successful payment no order points at. Returns the linked order id, or null.
 * The old payment id stays on the order in `replacedPaymentIntentIds`.
 */
export async function linkOrphanPayment(stripe: Stripe, paymentOrId: Stripe.PaymentIntent | string): Promise<string | null> {
  try {
    const payment = typeof paymentOrId === 'string' ? await stripe.paymentIntents.retrieve(paymentOrId) : paymentOrId;
    if (payment.status !== 'succeeded') return null;
    const userId = payment.metadata?.userId;
    if (!userId) return null;
    const orders = await db.getCollectionForOperations<OrphanCandidate>('orders');
    const paidAt = Date.now();
    const since = new Date(paidAt - MAX_AGE_MS);
    const candidates = (await orders
      .find({ user: userId, status: { $in: UNPAID_STATUSES }, paymentStatus: { $in: UNPAID_PAYMENTS }, createdAt: { $gte: since } } as never)
      .project({ orderId: 1, user: 1, status: 1, paymentStatus: 1, totalPaid: 1, storeCreditUsed: 1, createdAt: 1, stripePaymentIntentId: 1, items: 1 })
      .toArray()) as OrphanCandidate[];
    const chosen = chooseOrderForPayment({ id: payment.id, amount: payment.amount_received || payment.amount, created: payment.created, paidAt, metadata: payment.metadata }, candidates);
    if (!chosen) return null;
    // the old payment may still be open: close it so it can never be charged as well (best effort)
    const oldId = chosen.stripePaymentIntentId;
    const r = await orders.updateOne(
      { orderId: chosen.orderId, status: { $in: UNPAID_STATUSES }, paymentStatus: { $in: UNPAID_PAYMENTS } } as never,
      { $set: { stripePaymentIntentId: payment.id, updatedAt: new Date() }, ...(oldId ? { $addToSet: { replacedPaymentIntentIds: oldId } } : {}) } as never
    );
    if (r.modifiedCount === 0) return null;
    if (oldId && oldId !== payment.id) {
      try {
        const old = await stripe.paymentIntents.retrieve(oldId);
        if (!['succeeded', 'canceled', 'processing'].includes(old.status)) await stripe.paymentIntents.cancel(oldId);
      } catch (e) {
        console.warn('[Webhook] could not close the replaced payment', oldId, e instanceof Error ? e.message : e);
      }
    }
    console.log(`[Webhook] Linked payment ${payment.id} to unpaid order ${chosen.orderId} (was ${oldId ?? 'none'})`);
    return chosen.orderId;
  } catch (e) {
    console.error('[Webhook] could not link a payment to an order', e instanceof Error ? e.message : e);
    return null;
  }
}
