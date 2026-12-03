import { NextRequest, NextResponse } from 'next/server';
import { jwtHandler } from '@/lib/jwt';
import { Cart } from '@/types/cart';
import { MAX_TIP_AMOUNT, parseCustomTip, resolveTipAmount } from '@/lib/orderHelpers';
import Stripe from 'stripe';
import { ObjectId, type Filter } from 'mongodb';
import { db } from '@/lib/server/db';
import type { IUser } from '@/types/auth';
import { buildDraftPaymentMetadata, siteFromHeaders } from '@/lib/server/stripePaymentInfo';
import { findClosedLines } from '@/lib/server/availableDates';
import { appPlatformOf, channelOf } from '@/lib/server/appClient';
import { closedLinesMessage, legacyClosedDates } from '@/lib/server/orderCutoff';
import { saveCheckoutDraft } from '@/lib/server/checkoutDrafts';
import { findReusablePaymentIntent, claimIntentCreation, releaseIntentCreation, waitForOtherCreation } from '@/lib/server/reusablePaymentIntent';
import { creditForCheckout } from '@/lib/server/checkoutCredit';
import { syncPendingOrderAmounts } from '@/lib/server/pendingOrderAmounts';
import { combineFeeRegions, feeRegionForCard, feeRegionForStore } from '@/lib/cartLogic';
import { cardCountryFromToken } from '@/lib/server/cardCountry';
import { toDollars } from '@/lib/storeCredit';

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
if (!stripeSecretKey) {
  console.error('STRIPE_SECRET_KEY is not configured in environment variables');
}

const stripe = new Stripe(stripeSecretKey || 'sk_test_dummy_key_for_build', {
  apiVersion: '2025-10-29.clover',
});

interface PaymentIntentRequest {
  cart: Cart;
  tipPercentage: number;
  /** A tip typed in dollars; used instead of the percentage when present */
  tipAmount?: number;
  currency?: string;
  paymentIntentId?: string;
  /** Pay with the customer's store credit first */
  useStoreCredit?: boolean;
  /** The App Store country of the mobile app (3-letter code); missing on the website. A country other than the US means the international fee. */
  storeCountry?: string;
  /** The order already created for this payment (a retry): it keeps the credit it was created with */
  orderId?: string;
  /** Sent when the customer pressed Pay: Stripe's token of the card they entered, so a card from outside the US gets the international fee before it is charged */
  confirmationTokenId?: string;
}

function calculateCheckoutTotal(cart: Cart, tipPercentage: number, customTip?: number): number {
  const tipAmount = resolveTipAmount(cart.subtotal, tipPercentage, customTip);
  const discount = cart.appliedCoupon?.discountAmount || 0;
  return Number(
    (
      cart.subtotal +
      cart.platformFee +
      cart.deliveryFee +
      cart.tax +
      tipAmount -
      discount
    ).toFixed(2)
  );
}

/** Email/phone of the signed-in customer, so a draft payment can be traced to a person in Stripe. */
async function lookupCustomer(userId: string): Promise<{ name?: string; email?: string; phone?: string }> {
  try {
    const result = await db.readOne<IUser>('users', {
      _id: new ObjectId(userId),
    } as unknown as Filter<IUser>);
    return { name: result.data?.name, email: result.data?.email, phone: result.data?.phone };
  } catch (error) {
    console.warn('[payment-intent] Could not look up the customer for Stripe metadata:', error);
    return {};
  }
}

/** The payment saved on the customer's own unpaid order, or null. */
async function orderPaymentIntentId(orderId: string, userId: string): Promise<string | null> {
  try {
    const orders = await db.getCollectionForOperations<{ orderId: string; stripePaymentIntentId?: string }>('orders');
    const order = await orders.findOne({ orderId, user: userId, paymentStatus: { $in: ['unpaid', 'failed'] } } as never, { projection: { stripePaymentIntentId: 1 } });
    return order?.stripePaymentIntentId ?? null;
  } catch (error) {
    console.warn('[payment-intent] could not read the order\'s payment', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * POST /api/checkout/payment-intent
 * Creates or updates a Stripe PaymentIntent from cart totals only (no order yet).
 * Used to show the Payment Element immediately on checkout.
 */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const token = authHeader.replace('Bearer ', '');
    const verifyResult = jwtHandler.verifyToken(token);

    if (!verifyResult.success || !verifyResult.payload) {
      return NextResponse.json(
        { success: false, error: verifyResult.error || 'Invalid authentication token' },
        { status: 401 }
      );
    }

    const userId = verifyResult.payload.userId;
    // the app sends this header (the orders list uses it too): remembered on the checkout so the admin can tell app from website
    const channel = channelOf(request.headers);
    const appPlatform = appPlatformOf(request.headers) ?? undefined;
    const body: PaymentIntentRequest = await request.json();
    const { cart, tipPercentage, currency } = body;
    let paymentIntentId = body.paymentIntentId;
    const useStoreCredit = body.useStoreCredit === true;
    const pendingOrderId = typeof body.orderId === 'string' ? body.orderId : undefined;
    // a retry of an order that already exists always pays the payment saved on that order. The app could hold another payment (it had set up
    // two at once): charging that one left the order unpaid although the customer paid.
    if (pendingOrderId) {
      const own = await orderPaymentIntentId(pendingOrderId, userId);
      if (own && own !== paymentIntentId) {
        console.warn('[payment-intent] retry used another payment than the order holds; using the order\'s', { orderId: pendingOrderId, sent: paymentIntentId ?? null, own });
        paymentIntentId = own;
      }
    }

    if (!cart || !cart.days || cart.days.length === 0) {
      return NextResponse.json({ success: false, error: 'Cart is empty' }, { status: 400 });
    }

    if (body.tipAmount !== undefined && body.tipAmount !== null && parseCustomTip(body.tipAmount) === null) {
      return NextResponse.json({ success: false, error: `The tip must be from $0 to $${MAX_TIP_AMOUNT}` }, { status: 400 });
    }

    if (!cart.canCheckout) {
      return NextResponse.json(
        { success: false, error: 'Cart does not meet minimum order requirements' },
        { status: 400 }
      );
    }

    // Refuse days ordering has closed for (same rule as the menu, including a custom cutoff set by an
    // admin), so an old page or a stale cart cannot order a closed day
    const closedItems = await findClosedLines(
      cart.days.flatMap((day) => day.items.map((item) => ({ date: day.date, foodItemId: item.foodItem?._id, name: item.foodItem?.name, kind: item.listingType })))
    );
    if (closedItems.length > 0) {
      return NextResponse.json(
        { success: false, error: closedLinesMessage(closedItems), code: 'ORDER_CUTOFF_CLOSED', closedItems, closedDates: legacyClosedDates(closedItems) },
        { status: 409 }
      );
    }

    if (Math.round(calculateCheckoutTotal(cart, tipPercentage ?? 0, body.tipAmount) * 100) <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid order total' }, { status: 400 });
    }

    // a card from outside the US (known once the customer pressed Pay) or an App Store outside the US: the international fee
    const cardCountry = await cardCountryFromToken(body.confirmationTokenId);
    const feeRegion = combineFeeRegions(feeRegionForStore(body.storeCountry), feeRegionForCard(cardCountry));

    // store credit pays first; the card is only asked for what is left, and the Platform Fee follows the card part only
    const credit = await creditForCheckout({
      userId,
      region: feeRegion,
      cart,
      tipAmount: resolveTipAmount(cart.subtotal, tipPercentage ?? 0, body.tipAmount),
      discount: cart.appliedCoupon?.discountAmount || 0,
      useStoreCredit,
      orderId: pendingOrderId,
    });
    const totalPaid = credit.total;
    const amountCents = credit.cardCents;
    const creditApplied = toDollars(credit.creditCents);
    const creditFields = { creditApplied, cardAmount: toDollars(credit.cardCents), balance: toDollars(credit.balanceCents), platformFee: credit.platformFee, tax: credit.tax, total: credit.total, feeRegion, cardCountry };

    if (amountCents <= 0) {
      // the credit pays for everything: there is no card payment. An earlier card session for this checkout is closed: the one the page
      // sent, or (after a reload) the customer's open checkout payment, so it does not stay in Stripe as "Incomplete"
      if (!paymentIntentId && !pendingOrderId) paymentIntentId = (await findReusablePaymentIntent(stripe, userId, channel)) ?? undefined;
      if (paymentIntentId) {
        try {
          // only this customer's own payment that can still be closed (never someone else's, never a paid one)
          const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
          const closable = ['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(pi.status);
          if (pi.metadata?.userId === userId && closable) await stripe.paymentIntents.cancel(paymentIntentId);
          else if (pi.metadata?.userId !== userId) console.warn('[payment-intent] did not close a payment that is not this customer\'s', { paymentIntentId, userId });
        } catch (cancelError) {
          console.warn('[payment-intent] could not close the card session that store credit made unnecessary', cancelError instanceof Error ? cancelError.message : cancelError);
        }
      }
      return NextResponse.json({ success: true, data: { coveredByCredit: true, totalAmount: totalPaid, ...creditFields } });
    }

    // only a card payment needs Stripe: an order the store credit pays in full does not
    if (!stripeSecretKey || stripeSecretKey === 'sk_test_dummy_key_for_build') {
      return NextResponse.json(
        { success: false, error: 'Stripe is not properly configured' },
        { status: 500 }
      );
    }

    const customer = await lookupCustomer(userId);
    const metadata = buildDraftPaymentMetadata({
      userId,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      cart,
      totalPaid,
      site: siteFromHeaders(request.headers),
    });
    // an empty value clears the key in Stripe when the customer turned the credit off after it was set
    metadata.storeCreditUsed = credit.creditCents > 0 ? creditApplied.toFixed(2) : '';

    // the customer already started paying (the order exists) and changed the tip: the order follows the payment, so they agree
    if (pendingOrderId) {
      try {
        const sync = await syncPendingOrderAmounts({
          orderId: pendingOrderId,
          userId,
          tip: resolveTipAmount(cart.subtotal, tipPercentage ?? 0, body.tipAmount),
          total: totalPaid,
          platformFee: credit.platformFee,
          taxes: credit.tax,
          feeRegion,
          // the card the customer is retrying with (a declined card before it may have been from another country)
          cardCountry,
        });
        if (sync === 'updated') console.log('[payment-intent] pending order amounts updated', { orderId: pendingOrderId });
      } catch (syncError) {
        console.error('[payment-intent] could not update the pending order', syncError instanceof Error ? syncError.message : syncError);
      }
    }

    // a payment id sent by the browser is only used when it is this customer's own AND can still take a card (a stale page holding a
    // paid / cancelled payment, or someone else's id, never touches it and never causes a new payment while an open one exists)
    if (paymentIntentId) {
      let usable = false;
      try {
        const sent = await stripe.paymentIntents.retrieve(paymentIntentId);
        const own = (sent.metadata?.userId ?? null) === userId;
        const open = !['succeeded', 'canceled', 'processing', 'requires_capture'].includes(sent.status);
        usable = own && open;
        if (!own) console.warn('[payment-intent] ignored a payment that is not this customer\'s', { paymentIntentId, userId });
      } catch {
        usable = false;
      }
      if (!usable) paymentIntentId = undefined;
    }

    const tryUpdate = async (id: string) => {
      try {
        return await stripe.paymentIntents.update(id, { amount: amountCents, currency: currency || 'usd', metadata });
      } catch (updateError) {
        console.warn('Failed to update PaymentIntent:', { paymentIntentId: id, userId, error: updateError instanceof Error ? updateError.message : updateError });
        return null;
      }
    };
    const answer = async (pi: Stripe.PaymentIntent) => {
      // remember the cart so a customer who never finishes can be followed up (never blocks the payment)
      await saveCheckoutDraft({ paymentIntentId: pi.id, userId, customer, cart, total: totalPaid, channel, appPlatform });
      return NextResponse.json({
        success: true,
        data: { clientSecret: pi.client_secret, paymentIntentId: pi.id, totalAmount: totalPaid, ...creditFields },
      });
    };

    if (paymentIntentId) {
      const updated = await tryUpdate(paymentIntentId);
      if (updated) return answer(updated);
    }

    // no usable payment sent (a new visit, a reload, a stale page, or a second request while the first was still on its way): use the
    // customer's own open checkout payment again instead of making another one, so checkout leaves at most one "Incomplete" payment
    if (!pendingOrderId) {
      const reusable = await findReusablePaymentIntent(stripe, userId, channel);
      if (reusable && reusable !== paymentIntentId) {
        const updated = await tryUpdate(reusable);
        if (updated) {
          console.log('[payment-intent] reused the customer\'s open checkout payment', { paymentIntentId: updated.id });
          return answer(updated);
        }
      }
    }

    // several requests at the same moment (e.g. a page asking twice) must not each make a payment: one makes it, the others use it
    let holdsLock = false;
    if (!pendingOrderId) {
      holdsLock = await claimIntentCreation(userId, channel);
      if (!holdsLock) {
        const theirs = await waitForOtherCreation(stripe, userId, channel);
        const updated = theirs ? await tryUpdate(theirs) : null;
        if (updated) return answer(updated);
      }
    }

    try {
      const paymentIntent = await stripe.paymentIntents.create({
        amount: amountCents,
        currency: currency || 'usd',
        payment_method_types: ['card'],
        metadata,
        description: customer.email ? `NikFoods checkout (${customer.email})` : 'NikFoods checkout',
      });

      await saveCheckoutDraft({ paymentIntentId: paymentIntent.id, userId, customer, cart, total: totalPaid, channel, appPlatform });

      return NextResponse.json({
        success: true,
        data: {
          clientSecret: paymentIntent.client_secret,
          paymentIntentId: paymentIntent.id,
          totalAmount: totalPaid,
          ...creditFields,
        },
      });
    } finally {
      if (holdsLock) await releaseIntentCreation(userId, channel);
    }
  } catch (error) {
    console.error('Payment intent error:', {
      message: error instanceof Error ? error.message : String(error),
      stripeCode: (error as { code?: string })?.code,
      stripeType: (error as { type?: string })?.type,
      requestId: (error as { requestId?: string })?.requestId,
    });
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create payment intent',
      },
      { status: 500 }
    );
  }
}
