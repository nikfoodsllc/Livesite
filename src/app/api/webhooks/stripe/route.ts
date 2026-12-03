import { markDraftConverted } from '@/lib/server/checkoutDrafts';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/server/db';
import { linkOrphanPayment } from '@/lib/server/orphanPayment';
import { Order } from '@/types/order';
import { sendOrderConfirmationEmail, sendPaymentFailedEmail } from '@/lib/email';
import Stripe from 'stripe';
import { paymentMethodLabelFromCharge, resolvePaymentMethodLabel } from '@/lib/server/paymentMethodLabel';
import { paymentErrorFromIntent } from '@/lib/server/stripePaymentInfo';
import { refundFromCharge } from '@/lib/server/refundInfo';
import { fetchRefundNotes } from '@/lib/server/refundNotes';
import { annotatePaymentIntent } from '@/lib/server/stripePaymentNote';
import { fetchChargeFee } from '@/lib/server/stripeFee';
import { syncOrderSafely } from '@/lib/server/optimoRoute/sync';
import { notifyOrderSafely } from '@/lib/server/push/orderPush';
import { clearUserCartSafely } from '@/lib/server/userCart';
import { markOrderCreditApplied, reapplyReleasedCredit, restoreOrderCredit } from '@/lib/server/storeCredit';
import { closeReplacedPendingOrders } from '@/lib/server/pendingOrderCleanup';

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
if (!stripeSecretKey) {
  console.error('STRIPE_SECRET_KEY is not configured in environment variables');
}

const stripe = new Stripe(stripeSecretKey || 'sk_test_dummy_key_for_build', {
  apiVersion: '2025-10-29.clover',
});

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';

/**
 * POST /api/webhooks/stripe
 * Handles Stripe webhook events
 */
export async function POST(request: NextRequest) {
  try {
    // Check if Stripe is properly configured
    if (!stripeSecretKey || stripeSecretKey === 'sk_test_dummy_key_for_build') {
      console.error('Stripe is not properly configured for webhook handling');
      return NextResponse.json(
        { error: 'Stripe is not properly configured' },
        { status: 500 }
      );
    }

    // Get raw body for signature verification
    const body = await request.text();
    const signature = request.headers.get('stripe-signature');

    if (!signature) {
      console.error('No Stripe signature found');
      return NextResponse.json(
        { error: 'No signature' },
        { status: 400 }
      );
    }

    if (!webhookSecret) {
      console.error('Stripe webhook secret not configured');
      return NextResponse.json(
        { error: 'Webhook secret not configured' },
        { status: 500 }
      );
    }

    // Verify webhook signature
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error('Webhook signature verification failed:', err);
      return NextResponse.json(
        { error: `Webhook signature verification failed: ${err instanceof Error ? err.message : 'Unknown error'}` },
        { status: 400 }
      );
    }

    console.log(`[Webhook] Received event: ${event.type}`);

    // Handle the event
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log(`[Webhook] Payment succeeded for PaymentIntent: ${paymentIntent.id}`);

        // the checkout draft of this payment is no longer a lead (best effort, before anything that can fail)
        await markDraftConverted(paymentIntent.id, paymentIntent.metadata?.userId);

        // Find order by stripePaymentIntentId
        let orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: paymentIntent.id,
        });
        // no order points at this payment: link the unpaid order it was meant for (the app had set up two payments at once)
        if ((!orderResult.success || !orderResult.data) && (await linkOrphanPayment(stripe, paymentIntent))) {
          orderResult = await db.readOne<Order>('orders', { stripePaymentIntentId: paymentIntent.id });
        }

        if (!orderResult.success || !orderResult.data) {
          console.error(`[Webhook] Order not found for PaymentIntent: ${paymentIntent.id}`);
          return NextResponse.json(
            { error: 'Order not found' },
            { status: 404 }
          );
        }

        const order = orderResult.data;

        // Record the method Stripe actually used (Apple Pay, Google Pay, ...) instead of the
        // 'Credit Card' placeholder the order was created with
        const paymentMethodLabel = await resolvePaymentMethodLabel(stripe, paymentIntent);

        // Update order status
        const updateResult = await db.updateOne('orders',
          { orderId: order.orderId },
          {
            $set: {
              paymentStatus: 'paid',
              status: 'confirmed',
              ...(paymentMethodLabel ? { paymentMethod: paymentMethodLabel } : order.paymentMethod === 'N/A' ? { paymentMethod: 'Credit Card' } : {}),
              updatedAt: new Date(),
            },
          }
        );

        if (!updateResult.success) {
          console.error(`[Webhook] Failed to update order ${order.orderId}:`, updateResult.error);
          return NextResponse.json(
            { error: 'Failed to update order' },
            { status: 500 }
          );
        }

        console.log(`[Webhook] Order ${order.orderId} confirmed and marked as paid`);
        // store credit that was held for this order is now used for good
        if (order.storeCreditUsed) {
          await reapplyReleasedCredit(order);
          await markOrderCreditApplied(order.orderId);
        }
        await annotatePaymentIntent(
          stripe,
          paymentIntent.id,
          order,
          { kind: 'paid' },
          typeof paymentIntent.latest_charge === 'string' ? paymentIntent.latest_charge : paymentIntent.latest_charge?.id
        );

        try {
          console.log(`[Webhook] Sending confirmation email for successful payment order: ${order.orderId}`);
          const emailResult = await sendOrderConfirmationEmail(order);

          if (emailResult.success) {
            console.log(`[Webhook] Confirmation email sent successfully for order: ${order.orderId}`, {
              messageId: emailResult.messageId,
              statusInfo: emailResult.statusInfo,
            });
          } else {
            console.error(`[Webhook] Failed to send confirmation email for order: ${order.orderId}`, {
              error: emailResult.error,
              statusInfo: emailResult.statusInfo,
            });
          }
        } catch (emailError) {
          console.error(`[Webhook] Exception sending confirmation email for order: ${order.orderId}:`, emailError);
        }

        // The app's "Order confirmed" notification (once per order, even though two Stripe events arrive; does nothing unless PUSH is on)
        await notifyOrderSafely(order.orderId, 'confirmed');
        // the paid cart is gone on every device the customer is signed in on
        await clearUserCartSafely(order.user ? String(order.user) : null);

        // Put the delivery stop on the OptimoRoute plan (does nothing unless OPTIMOROUTE_SYNC is on; never fails the payment)
        await syncOrderSafely(order.orderId);
        // the customer's earlier unpaid checkouts from the last 7 days are replaced by this order
        await closeReplacedPendingOrders(order);

        break;
      }

      case 'charge.succeeded': {
        const charge = event.data.object as Stripe.Charge;
        console.log(`[Webhook] Charge succeeded: ${charge.id}`);

        if (!charge.payment_intent) {
          console.error('[Webhook] No payment intent found for charge');
          break;
        }

        // Find order by stripePaymentIntentId
        let orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: charge.payment_intent.toString(),
        });
        // same as payment_intent.succeeded: the charge may arrive first
        if ((!orderResult.success || !orderResult.data) && (await linkOrphanPayment(stripe, charge.payment_intent.toString()))) {
          orderResult = await db.readOne<Order>('orders', { stripePaymentIntentId: charge.payment_intent.toString() });
        }

        if (!orderResult.success || !orderResult.data) {
          console.error(`[Webhook] Order not found for PaymentIntent: ${charge.payment_intent}`);
          return NextResponse.json(
            { error: 'Order not found' },
            { status: 404 }
          );
        }

        const order = orderResult.data;

        // Record the method Stripe actually used (Apple Pay, Google Pay, ...) instead of the
        // 'Credit Card' placeholder the order was created with
        const paymentMethodLabel = paymentMethodLabelFromCharge(charge);

        // Update order status
        const updateResult = await db.updateOne('orders',
          { orderId: order.orderId },
          {
            $set: {
              paymentStatus: 'paid',
              status: 'confirmed',
              ...(paymentMethodLabel ? { paymentMethod: paymentMethodLabel } : order.paymentMethod === 'N/A' ? { paymentMethod: 'Credit Card' } : {}),
              updatedAt: new Date(),
            },
          }
        );

        if (!updateResult.success) {
          console.error(`[Webhook] Failed to update order ${order.orderId}:`, updateResult.error);
          return NextResponse.json(
            { error: 'Failed to update order' },
            { status: 500 }
          );
        }

        console.log(`[Webhook] Order ${order.orderId} confirmed and marked as paid`);

        // Send order confirmation email
        try {
          console.log(`[Webhook] Sending confirmation email for successful payment order: ${order.orderId}`);
          const emailResult = await sendOrderConfirmationEmail(order);

          if (emailResult.success) {
            console.log(`[Webhook] Confirmation email sent successfully for order: ${order.orderId}`, {
              messageId: emailResult.messageId,
              statusInfo: emailResult.statusInfo,
            });
          } else {
            console.error(`[Webhook] Failed to send confirmation email for order: ${order.orderId}`, {
              error: emailResult.error,
              statusInfo: emailResult.statusInfo,
            });
          }
        } catch (emailError) {
          console.error(`[Webhook] Exception sending confirmation email for order: ${order.orderId}:`, emailError);
          // Email failure should not break webhook processing - continue with normal flow
        }

        await notifyOrderSafely(order.orderId, 'confirmed');
        // the paid cart is gone on every device the customer is signed in on
        await clearUserCartSafely(order.user ? String(order.user) : null);

        // The same stop as in payment_intent.succeeded; only the first of the two events creates it (a short wait here)
        await syncOrderSafely(order.orderId, 4000);

        // Record what Stripe charged us for this payment (shown in the admin, never to customers).
        // Best effort, and done AFTER the confirmation email: waiting for Stripe to attach the fee can take a few
        // seconds and must never delay the email. A fee still missing here is picked up by charge.updated.
        const feeInfo = await fetchChargeFee(stripe, charge);
        if (feeInfo) {
          const feeResult = await db.updateOne('orders', { orderId: order.orderId }, { $set: feeInfo });
          if (!feeResult.success) {
            console.error(`[Webhook] Failed to save the Stripe fee for order ${order.orderId}:`, feeResult.error);
          } else {
            console.log(`[Webhook] Saved the Stripe fee for order ${order.orderId}`);
          }
        } else {
          console.warn(`[Webhook] No Stripe fee available yet for order ${order.orderId} (charge ${charge.id})`);
        }

        break;
      }
      case 'charge.updated': {
        // Stripe sends this when it attaches the balance transaction (the fee) to a charge. It only matters for
        // orders whose fee was not available when the payment succeeded; everything else is acknowledged.
        const charge = event.data.object as Stripe.Charge;
        if (!charge.payment_intent || charge.status !== 'succeeded') break;

        const orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: charge.payment_intent.toString(),
        });
        const order = orderResult.success ? orderResult.data : null;
        if (!order || order.stripeFee !== undefined) break;

        const feeInfo = await fetchChargeFee(stripe, charge, { retries: 0 });
        if (feeInfo) {
          const feeResult = await db.updateOne('orders', { orderId: order.orderId }, { $set: feeInfo });
          if (!feeResult.success) {
            console.error(`[Webhook] Failed to save the Stripe fee for order ${order.orderId}:`, feeResult.error);
          } else {
            console.log(`[Webhook] Saved the Stripe fee for order ${order.orderId} (charge.updated)`);
          }
        }
        break;
      }

      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log(`[Webhook] Payment failed for PaymentIntent: ${paymentIntent.id}`);

        // Find order by stripePaymentIntentId
        const orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: paymentIntent.id,
        });

        if (!orderResult.success || !orderResult.data) {
          console.error(`[Webhook] Order not found for PaymentIntent: ${paymentIntent.id}`);
          return NextResponse.json(
            { error: 'Order not found' },
            { status: 404 }
          );
        }

        const order = orderResult.data;

        // Keep Stripe's reason (error code, decline code, message) on the order, not just in the email
        const paymentError = paymentErrorFromIntent(paymentIntent, 'payment_failed');
        console.warn(`[Webhook] Payment failed for order ${order.orderId}`, {
          paymentIntentId: paymentIntent.id,
          code: paymentError.code,
          declineCode: paymentError.declineCode,
          type: paymentError.type,
          paymentMethodType: paymentError.paymentMethodType,
        });

        // Update order status to failed
        const updateResult = await db.updateOne('orders',
          { orderId: order.orderId },
          {
            $set: {
              paymentStatus: 'failed',
              status: 'cancelled',
              paymentError,
              updatedAt: new Date(),
            },
            $inc: { paymentAttempts: 1 },
          }
        );

        if (!updateResult.success) {
          console.error(`[Webhook] Failed to update order ${order.orderId}:`, updateResult.error);
          return NextResponse.json(
            { error: 'Failed to update order' },
            { status: 500 }
          );
        }

        console.log(`[Webhook] Order ${order.orderId} marked as failed`);

        // The customer keeps their store credit: a failed payment hands it back at once (website orders). Retrying the same order and
        // paying takes it again (reapplyReleasedCredit on success), so the credit is spent only when the order is actually paid.
        // Pay-link orders an admin entered keep their own rules (the customer switches the credit off on the pay page, or it returns after 3 hours).
        if (order.storeCreditUsed && order.source !== 'admin') {
          try {
            const given = await restoreOrderCredit(order.orderId, 'The card payment failed');
            if (given > 0) console.log(`[Webhook] Gave ${given} cents of store credit back for failed order ${order.orderId}`);
          } catch (creditError) {
            console.error(`[Webhook] Could not give the store credit back for ${order.orderId}:`, creditError);
          }
        }
        await annotatePaymentIntent(stripe, paymentIntent.id, order, {
          kind: 'failed',
          code: paymentError.code,
          declineCode: paymentError.declineCode,
          attempts: (order.paymentAttempts ?? 0) + 1,
        });

        // An order an admin entered is paid from its own pay link, not from the website's checkout; the failure email
        // sends the customer to /checkout with an empty cart, so it is not sent (the customer sees the error on the pay page)
        if (order.source === 'admin') {
          console.log(`[Webhook] Not sending the payment failed email for admin-entered order: ${order.orderId}`);
          break;
        }

        // the app tells the customer too (once per order)
        await notifyOrderSafely(order.orderId, 'payment_failed');

        if (order.paymentFailedEmailStatus?.status === 'sent') {
          console.log(`[Webhook] Payment failed email already sent for order: ${order.orderId}`);
          break;
        }

        const failureReason =
          paymentIntent.last_payment_error?.message ?? 'Payment could not be processed.';

        try {
          console.log(`[Webhook] Sending payment failed email for order: ${order.orderId}`);
          const emailResult = await sendPaymentFailedEmail(order, failureReason);

          if (emailResult.skipped) {
            console.log(`[Webhook] Payment failed email skipped for order: ${order.orderId}`);
          } else if (emailResult.success) {
            console.log(`[Webhook] Payment failed email sent successfully for order: ${order.orderId}`, {
              messageId: emailResult.messageId,
              statusInfo: emailResult.statusInfo,
            });
          } else {
            console.error(`[Webhook] Failed to send payment failed email for order: ${order.orderId}`, {
              error: emailResult.error,
              statusInfo: emailResult.statusInfo,
            });
          }
        } catch (emailError) {
          console.error(`[Webhook] Exception sending payment failed email for order: ${order.orderId}:`, emailError);
        }

        break;
      }

      case 'payment_intent.canceled': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log(`[Webhook] PaymentIntent canceled: ${paymentIntent.id}`);

        const orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: paymentIntent.id,
        });

        // Nothing to update when there is no order (e.g. we canceled it ourselves because the order
        // could not be saved): acknowledge instead of 404 so Stripe does not keep retrying.
        if (!orderResult.success || !orderResult.data) {
          console.log(`[Webhook] No order for canceled PaymentIntent ${paymentIntent.id}; nothing to update`);
          break;
        }

        const order = orderResult.data;
        if (order.paymentStatus === 'paid') {
          console.warn(`[Webhook] Ignoring cancel for already paid order ${order.orderId}`);
          break;
        }

        const paymentError = paymentErrorFromIntent(paymentIntent, 'canceled');
        const updateResult = await db.updateOne('orders',
          { orderId: order.orderId },
          {
            $set: {
              paymentStatus: 'failed',
              status: 'cancelled',
              paymentError,
              updatedAt: new Date(),
            },
          }
        );
        if (!updateResult.success) {
          console.error(`[Webhook] Failed to update canceled order ${order.orderId}:`, updateResult.error);
          return NextResponse.json({ error: 'Failed to update order' }, { status: 500 });
        }
        console.log(`[Webhook] Order ${order.orderId} marked as canceled`, { code: paymentError.code });
        // the card payment was cancelled: any store credit held for the order goes back to the customer
        if (order.storeCreditUsed) await restoreOrderCredit(order.orderId, 'The card payment was cancelled');
        await annotatePaymentIntent(stripe, paymentIntent.id, order, {
          kind: 'canceled',
          reason: paymentIntent.cancellation_reason || 'canceled',
        });
        break;
      }
      case 'payment_intent.requires_action': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log(`[Webhook] PaymentIntent needs customer action (e.g. 3D Secure): ${paymentIntent.id}`);

        // Record when the customer was sent to authenticate, so payments stuck there can be spotted
        const updateResult = await db.updateOne('orders',
          { stripePaymentIntentId: paymentIntent.id, paymentStatus: 'unpaid' },
          { $set: { paymentActionRequiredAt: new Date(), updatedAt: new Date() } }
        );
        if (!updateResult.success) {
          console.error(`[Webhook] Failed to record requires_action for ${paymentIntent.id}:`, updateResult.error);
        }

        const pendingOrder = await db.readOne<Order>('orders', { stripePaymentIntentId: paymentIntent.id });
        if (pendingOrder.success && pendingOrder.data) {
          await annotatePaymentIntent(stripe, paymentIntent.id, pendingOrder.data, { kind: 'needs_action' });
        }
        break;
      }
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        console.log(`[Webhook] Charge refunded: ${charge.id}`);

        if (!charge.payment_intent) {
          console.error('[Webhook] No payment intent found for charge');
          break;
        }

        // Find order by stripePaymentIntentId
        const orderResult = await db.readOne<Order>('orders', {
          stripePaymentIntentId: charge.payment_intent.toString(),
        });

        if (!orderResult.success || !orderResult.data) {
          console.error(`[Webhook] Order not found for PaymentIntent: ${charge.payment_intent}`);
          return NextResponse.json(
            { error: 'Order not found' },
            { status: 404 }
          );
        }

        const order = orderResult.data;

        // Record how much was refunded. Only a refund of the whole charge cancels the order; a
        // partial refund (e.g. one missing item) leaves it paid and active.
        const refund = refundFromCharge(charge);
        const now = new Date();
        const refundNotes = await fetchRefundNotes(stripe, charge.id);
        const updateResult = await db.updateOne('orders',
          { orderId: order.orderId },
          {
            $set: {
              ...(refundNotes.length > 0 ? { stripeRefunds: refundNotes } : {}),
              refundedAmount: refund.refundedAmount,
              refundedAt: now,
              ...(refund.fullyRefunded ? { paymentStatus: 'refunded', status: 'cancelled' } : {}),
              updatedAt: now,
            },
          }
        );

        if (!updateResult.success) {
          console.error(`[Webhook] Failed to update order ${order.orderId}:`, updateResult.error);
          return NextResponse.json(
            { error: 'Failed to update order' },
            { status: 500 }
          );
        }

        // a fully refunded order is cancelled: the store credit it used goes back to the customer
        if (refund.fullyRefunded && order.storeCreditUsed) await restoreOrderCredit(order.orderId, 'The order was fully refunded');

        console.log(
          `[Webhook] Order ${order.orderId} ${refund.fullyRefunded ? 'fully refunded' : 'partially refunded'}`,
          { refundedAmount: refund.refundedAmount, chargeId: charge.id }
        );
        break;
      }

      default:
        console.log(`[Webhook] Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('[Webhook] Error processing webhook:', error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Internal server error',
      },
      { status: 500 }
    );
  }
}
