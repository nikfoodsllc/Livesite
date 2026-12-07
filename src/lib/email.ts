'use server';

import { MailtrapClient } from 'mailtrap';
import { Resend } from 'resend';
import { getOrderConfirmationEmailTemplate, getOrderConfirmationEmailSubject } from '@/templates/orderConfirmation';
import { getPaymentFailedEmailTemplate, getPaymentFailedEmailSubject } from '@/templates/paymentFailed';
import { Order, EmailStatusInfo, CustomerInfo } from '@/types/order';
import { EmailType } from '@/types/email';
import { emailAnalytics } from '@/lib/emailAnalytics';
import { IUser } from '@/types/auth';
import { Filter, ObjectId } from 'mongodb';
import {
  claimConfirmationEmail,
  releaseConfirmationEmailLock,
  type OrdersCollectionLike,
} from '@/lib/server/emailClaim';

// Initialize email analytics (this will be called when the module is imported)
import '@/lib/emailAnalyticsInit';
import { EMAIL_LOGO_CID, EMAIL_LOGO_FILENAME, EMAIL_LOGO_PNG_BASE64 } from '@/lib/emailLogo';
import { EMAIL_BADGE_CID, EMAIL_BADGE_FILENAME, EMAIL_BADGE_PNG_BASE64, EMAIL_SHOWS_PLAY_BADGE, PLAY_BADGE_CID, PLAY_BADGE_FILENAME, PLAY_BADGE_PNG_BASE64 } from '@/lib/emailAppBadge';
import { isQuoteOrder } from '@/lib/quoteOrder';
import { markTestSubject } from '@/lib/emailSubject';
import { getReplyTo } from '@/lib/replyTo';

// Enhanced logging configuration
const logPrefix = '[Email Service]';
const emailProvider = process.env.EMAIL_PROVIDER === 'mailtrap' ? 'mailtrap' : 'resend';
const resendApiKey = process.env.RESEND_API_KEY;
const mailtrapApiToken = process.env.MAILTRAP_API_TOKEN;
const mailtrapUseSandbox = process.env.MAILTRAP_USE_SANDBOX === 'true';
const mailtrapInboxId = process.env.MAILTRAP_INBOX_ID
  ? Number(process.env.MAILTRAP_INBOX_ID)
  : undefined;
const fromEmail = process.env.RESEND_FROM_EMAIL || '"Nikfoods" <no-reply@nikfoods-email.synngular.com>';
const mailtrapFromEmail = process.env.MAILTRAP_FROM_EMAIL || 'hello@demomailtrap.co';
const mailtrapFromName = process.env.MAILTRAP_FROM_NAME || 'Nikfoods Test';
const orderConfirmationBccEmail = process.env.ORDER_CONFIRMATION_BCC_EMAIL?.trim();
const bccEmails = orderConfirmationBccEmail ? orderConfirmationBccEmail.split(',').map(e => e.trim()) : [];

// Email retry configuration
const MAX_RETRY_ATTEMPTS = parseInt(process.env.EMAIL_MAX_RETRY_ATTEMPTS || '3');

type TransactionalEmailParams = {
  to: string[];
  subject: string;
  html: string;
  bcc?: string[];
  category?: string;
  /** Attach the NikFoods logo as an inline image (the HTML references it as src="cid:nikfoods-logo"). */
  inlineLogo?: boolean;
  /** Also attach the store badges (the HTML references them as src="cid:app-store-badge" and, while Android is on, "cid:google-play-badge"). */
  inlineAppBadge?: boolean;
};

// Validate environment configuration
const isConfigured =
  emailProvider === 'mailtrap'
    ? !!mailtrapApiToken &&
      !!mailtrapFromEmail &&
      (!mailtrapUseSandbox || !!mailtrapInboxId)
    : !!resendApiKey && !!fromEmail;

if (!isConfigured) {
  console.warn(`${logPrefix} Email service not properly configured (provider: ${emailProvider}):`);
  if (emailProvider === 'mailtrap') {
    if (!mailtrapApiToken) console.warn(`  - MAILTRAP_API_TOKEN is missing`);
    if (!mailtrapFromEmail) console.warn(`  - MAILTRAP_FROM_EMAIL is missing`);
    if (mailtrapUseSandbox && !mailtrapInboxId) {
      console.warn(`  - MAILTRAP_INBOX_ID is missing (required when MAILTRAP_USE_SANDBOX=true)`);
    }
  } else {
    if (!resendApiKey) console.warn(`  - RESEND_API_KEY is missing`);
    if (!fromEmail) console.warn(`  - RESEND_FROM_EMAIL is missing`);
  }
} else {
  console.log(
    `${logPrefix} Email service configured with provider: ${emailProvider}` +
      (emailProvider === 'mailtrap'
        ? ` (${mailtrapUseSandbox ? `sandbox inbox ${mailtrapInboxId}` : 'sending API'})`
        : '')
  );
}

// Initialize email clients conditionally to avoid build-time errors
let resend: Resend | null = null;
if (emailProvider === 'resend' && resendApiKey) {
  resend = new Resend(resendApiKey);
} else if (emailProvider === 'resend') {
  console.warn(`${logPrefix} RESEND_API_KEY not available, Resend client not initialized`);
}

let mailtrap: MailtrapClient | null = null;
if (emailProvider === 'mailtrap' && mailtrapApiToken) {
  mailtrap = new MailtrapClient({
    token: mailtrapApiToken,
    sandbox: mailtrapUseSandbox,
    testInboxId: mailtrapUseSandbox ? mailtrapInboxId : undefined,
  });
} else if (emailProvider === 'mailtrap') {
  console.warn(`${logPrefix} MAILTRAP_API_TOKEN not available, Mailtrap client not initialized`);
}

/**
 * Sends the email to `to`. When `bcc` is given, each of those addresses (the team's copy) gets its OWN identical email
 * afterwards instead of a Bcc on the customer's message: a Bcc shares the customer's message id and tracking pixel, so
 * a team member opening their copy would mark the customer's email as opened. The copy has its own message id, which
 * the Resend webhook does not match to any order, so it never changes an order. A failed copy never fails the send.
 */
async function sendTransactionalEmail(
  params: TransactionalEmailParams
): Promise<{ messageId?: string }> {
  const { bcc, ...rest } = params;
  const result = await sendOneEmail(rest);

  const customers = new Set(rest.to.map((e) => e.toLowerCase()));
  for (const copy of (bcc ?? []).filter((e) => e && !customers.has(e.toLowerCase()))) {
    try {
      // Resend allows about 2 sends a second per team: wait a moment so the copy is not rejected as too fast
      await new Promise((resolve) => setTimeout(resolve, 700));
      await sendOneEmail({ ...rest, to: [copy] });
    } catch (copyError) {
      console.error(`${logPrefix} Could not send the team copy of "${rest.subject}"`, copyError instanceof Error ? copyError.message : copyError);
    }
  }
  return result;
}

async function sendOneEmail(
  params: Omit<TransactionalEmailParams, 'bcc'>
): Promise<{ messageId?: string }> {
  if (emailProvider === 'mailtrap') {
    if (!mailtrap) {
      throw new Error('Mailtrap client not initialized - missing API token');
    }

    const result = await mailtrap.send({
      from: {
        email: mailtrapFromEmail,
        name: mailtrapFromName,
      },
      to: params.to.map((email) => ({ email })),
      reply_to: { email: getReplyTo() },
      subject: markTestSubject(params.subject),
      html: params.html,
      category: params.category || 'Transactional',
      attachments:
        params.inlineLogo || params.inlineAppBadge
          ? [
              ...(params.inlineLogo
                ? [{ filename: EMAIL_LOGO_FILENAME, type: 'image/png', content: Buffer.from(EMAIL_LOGO_PNG_BASE64, 'base64'), disposition: 'inline' as const, content_id: EMAIL_LOGO_CID }]
                : []),
              ...(params.inlineAppBadge
                ? [{ filename: EMAIL_BADGE_FILENAME, type: 'image/png', content: Buffer.from(EMAIL_BADGE_PNG_BASE64, 'base64'), disposition: 'inline' as const, content_id: EMAIL_BADGE_CID }]
                : []),
              ...(params.inlineAppBadge && EMAIL_SHOWS_PLAY_BADGE
                ? [{ filename: PLAY_BADGE_FILENAME, type: 'image/png', content: Buffer.from(PLAY_BADGE_PNG_BASE64, 'base64'), disposition: 'inline' as const, content_id: PLAY_BADGE_CID }]
                : []),
            ]
          : undefined,
    });

    return { messageId: result.message_ids[0] };
  }

  if (!resend) {
    throw new Error('Resend client not initialized - missing API key');
  }

  const result = await resend.emails.send({
    from: fromEmail,
    to: params.to,
    replyTo: getReplyTo(),
    subject: markTestSubject(params.subject),
    html: params.html,
    attachments:
      params.inlineLogo || params.inlineAppBadge
        ? [
            ...(params.inlineLogo
              ? [{ filename: EMAIL_LOGO_FILENAME, contentType: 'image/png', content: Buffer.from(EMAIL_LOGO_PNG_BASE64, 'base64'), contentId: EMAIL_LOGO_CID }]
              : []),
            ...(params.inlineAppBadge
              ? [{ filename: EMAIL_BADGE_FILENAME, contentType: 'image/png', content: Buffer.from(EMAIL_BADGE_PNG_BASE64, 'base64'), contentId: EMAIL_BADGE_CID }]
              : []),
            ...(params.inlineAppBadge && EMAIL_SHOWS_PLAY_BADGE
              ? [{ filename: PLAY_BADGE_FILENAME, contentType: 'image/png', content: Buffer.from(PLAY_BADGE_PNG_BASE64, 'base64'), contentId: PLAY_BADGE_CID }]
              : []),
          ]
        : undefined,
  });

  return { messageId: result.data?.id };
}

/**
 * Send password reset OTP email
 */
export async function sendPasswordResetOTP(
  email: string,
  otp: string
): Promise<{ success: boolean; error?: string }> {
  const functionName = 'sendPasswordResetOTP';
  console.log(`${logPrefix} ${functionName} - Starting email send to: ${email}`);

  try {
    // Check configuration
    if (!isConfigured) {
      console.warn(`${logPrefix} ${functionName} - Email service not configured, skipping send to: ${email}`);
      return { success: true }; // Graceful fallback
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      console.error(`${logPrefix} ${functionName} - Invalid email format: ${email}`);
      return {
        success: false,
        error: 'Invalid email format',
      };
    }

    console.log(`${logPrefix} ${functionName} - Sending email with data:`, {
      from: fromEmail,
      to: email,
      subject: 'Reset Your Password - NikFoods',
      hasHtml: !!getPasswordResetEmailTemplate(otp),
      otpLength: otp?.length || 0,
    });

    const result = await sendTransactionalEmail({
      to: [email],
      subject: 'Reset Your Password - NikFoods',
      html: getPasswordResetEmailTemplate(otp),
      category: 'Password Reset',
      inlineLogo: true,
    });

    console.log(`${logPrefix} ${functionName} - Email sent successfully:`, {
      messageId: result.messageId,
      to: email,
    });

    // Track email sent event
    if (result.messageId && emailProvider === 'resend') {
      try {
        await emailAnalytics.trackEmailSent(
          result.messageId,
          'password_reset' as EmailType,
          email,
          undefined, // No order ID for password reset
          undefined, // No user ID available
          'Reset Your Password - NikFoods',
          fromEmail
        );
      } catch (analyticsError) {
        console.error(`${logPrefix} ${functionName} - Failed to track email analytics:`, analyticsError);
        // Don't fail the email send if analytics tracking fails
      }
    }

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} ${functionName} - Failed to send email to ${email}:`, {
      error: errorMessage,
      stack: error instanceof Error ? error.stack : undefined,
      email: email,
      isConfigured,
    });

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Update order email status in database
 */
async function updateOrderEmailStatus(
  orderId: string,
  statusInfo: EmailStatusInfo
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db } = await import('@/lib/server/db');
    const result = await db.updateOne(
      'orders',
      { orderId },
      {
        $set: {
          emailStatus: statusInfo,
          updatedAt: new Date(),
        },
      }
    );

    if (!result.success) {
      console.error(`${logPrefix} Failed to update email status for order ${orderId}:`, result.error);
      return { success: false, error: result.error };
    }

    console.log(`${logPrefix} Updated email status for order ${orderId}:`, {
      status: statusInfo.status,
      attempts: statusInfo.attempts,
      lastAttempt: statusInfo.lastAttempt,
      messageId: statusInfo.messageId,
    });

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} Exception updating email status for order ${orderId}:`, error);
    return { success: false, error: errorMessage };
  }
}

async function resolveProfileCustomerDetails(order: Order): Promise<CustomerInfo> {
  const fallback = order.customerInfo;

  if (!order.user) {
    return fallback;
  }

  try {
    const { db } = await import('@/lib/server/db');
    const userResult = await db.readOne<IUser>('users', {
      _id: new ObjectId(order.user),
    } as unknown as Filter<IUser>);

    if (!userResult.success || !userResult.data) {
      return fallback;
    }

    const user = userResult.data;

    return {
      name: user.name?.trim() || fallback.name,
      email: user.email?.trim() || fallback.email,
      phone: user.phone?.trim() || fallback.phone,
    };
  } catch (error) {
    console.error(`${logPrefix} Failed to load profile customer details for order ${order.orderId}:`, error);
    return fallback;
  }
}

/**
 * Send order confirmation email with enhanced tracking
 */
export async function sendOrderConfirmationEmail(
  order: Order
): Promise<{ success: boolean; error?: string; messageId?: string; statusInfo?: EmailStatusInfo }> {
  const functionName = 'sendOrderConfirmationEmail';

  // a quote sends no email at all (customer or support), whoever asks: the webhook, the retry job or the admin's resend button
  if (isQuoteOrder(order)) {
    return { success: false, error: 'This order is a quote: no emails are sent for it' };
  }

  // Initialize status info
  const currentStatus: EmailStatusInfo = order.emailStatus || {
    status: 'pending',
    attempts: 0,
    lastAttempt: undefined,
    error: undefined,
    messageId: undefined,
  };

  if (currentStatus.status === 'sent') {
    console.log(`${logPrefix} ${functionName} - Confirmation email already sent for order: ${order.orderId}`);
    return { success: true, statusInfo: currentStatus, messageId: currentStatus.messageId };
  }

  // The status as it is in the database once this request holds the send lock (see emailClaim.ts)
  let baseStatus: EmailStatusInfo = currentStatus;
  let holdsSendLock = false;
  let ordersCollection: OrdersCollectionLike | null = null;

  try {
    // Check configuration
    if (!isConfigured) {
      console.warn(`${logPrefix} ${functionName} - Email service not configured, skipping order confirmation email`);
      const skippedStatus = {
        ...currentStatus,
        status: 'failed' as const,
        lastAttempt: new Date(),
        error: 'Email service not configured',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderEmailStatus(order.orderId, skippedStatus);
      return { success: false, error: 'Email service not configured', statusInfo: skippedStatus };
    }

    // Validate required order data
    if (!order.orderId || !order.customerInfo || !order.customerInfo.email) {
      console.error(`${logPrefix} ${functionName} - Missing required order data:`, {
        hasOrderId: !!order.orderId,
        hasCustomerInfo: !!order.customerInfo,
        hasEmail: !!order.customerInfo?.email,
        order: order.orderId,
      });
      const errorStatus = {
        ...currentStatus,
        status: 'failed' as const,
        lastAttempt: new Date(),
        error: 'Missing required order data for email send',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderEmailStatus(order.orderId, errorStatus);
      return {
        success: false,
        error: 'Missing required order data for email send',
        statusInfo: errorStatus,
      };
    }

    const email = order.customerInfo.email;
    const subject = getOrderConfirmationEmailSubject(order);
    const profileCustomerDetails = await resolveProfileCustomerDetails(order);

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      console.error(`${logPrefix} ${functionName} - Invalid email format: ${email}`);
      const errorStatus = {
        ...currentStatus,
        status: 'failed' as const,
        lastAttempt: new Date(),
        error: 'Invalid customer email format',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderEmailStatus(order.orderId, errorStatus);
      return {
        success: false,
        error: 'Invalid customer email format',
        statusInfo: errorStatus,
      };
    }

    // Validate BCC email addresses if configured
    if (bccEmails.length > 0) {
      const invalidBccEmails: string[] = [];
      for (const bccEmail of bccEmails) {
        if (!emailRegex.test(bccEmail)) {
          invalidBccEmails.push(bccEmail);
        }
      }

      if (invalidBccEmails.length > 0) {
        console.error(`${logPrefix} ${functionName} - Invalid BCC email format:`, invalidBccEmails);
        const errorStatus = {
          ...currentStatus,
          status: 'failed' as const,
          lastAttempt: new Date(),
          error: `Invalid BCC email format: ${invalidBccEmails.join(', ')}`,
          attempts: currentStatus.attempts + 1,
        };
        await updateOrderEmailStatus(order.orderId, errorStatus);
        return {
          success: false,
          error: `Invalid BCC email format: ${invalidBccEmails.join(', ')}`,
          statusInfo: errorStatus,
        };
      }
    }

    // Take the right to send. Stripe sends two events when a payment succeeds and each one calls this
    // function, so without an atomic claim both could send before either had recorded "sent".
    const { db: ordersDb } = await import('@/lib/server/db');
    ordersCollection = (await ordersDb.getCollectionForOperations('orders')) as unknown as OrdersCollectionLike;
    const claim = await claimConfirmationEmail(ordersCollection, order.orderId);
    if (claim.kind === 'already_sent') {
      console.log(`${logPrefix} ${functionName} - Confirmation email already sent for order: ${order.orderId}`);
      return {
        success: true,
        statusInfo: claim.emailStatus ?? currentStatus,
        messageId: claim.emailStatus?.messageId,
      };
    }
    if (claim.kind === 'in_progress') {
      console.log(`${logPrefix} ${functionName} - Another request is already sending the confirmation email for order: ${order.orderId}; skipping`);
      return { success: true, statusInfo: currentStatus };
    }
    if (claim.kind === 'claimed') {
      holdsSendLock = true;
      if (claim.emailStatus) baseStatus = claim.emailStatus;
    }

    // Update status to 'retrying' if this is a retry attempt
    const attemptStatus: EmailStatusInfo = {
      ...baseStatus,
      status: baseStatus.attempts > 0 ? 'retrying' : 'pending',
      lastAttempt: new Date(),
      attempts: baseStatus.attempts + 1,
    };

    // Update status before sending
    await updateOrderEmailStatus(order.orderId, attemptStatus);

    console.log(`${logPrefix} ${functionName} - Sending order confirmation email:`, {
      orderId: order.orderId,
      to: email,
      bcc: bccEmails.length > 0 ? bccEmails : undefined,
      from: fromEmail,
      subject: subject,
      hasItems: !!order.items && order.items.length > 0,
      totalAmount: order.totalPaid,
      status: order.status,
      attempt: attemptStatus.attempts,
      maxAttempts: MAX_RETRY_ATTEMPTS,
      displayProfileCustomerDetails: !!order.user,
    });

    // Generate email template
    let emailHtml: string;
    try {
      emailHtml = getOrderConfirmationEmailTemplate(order, profileCustomerDetails);
      if (!emailHtml || emailHtml.trim().length === 0) {
        throw new Error('Email template is empty');
      }
    } catch (templateError) {
      console.error(`${logPrefix} ${functionName} - Failed to generate email template:`, templateError);
      const errorStatus = {
        ...attemptStatus,
        status: 'failed' as const,
        error: 'Failed to generate email template',
      };
      await updateOrderEmailStatus(order.orderId, errorStatus);
      return {
        success: false,
        error: 'Failed to generate email template',
        statusInfo: errorStatus,
      };
    }

    const result = await sendTransactionalEmail({
      to: [email],
      subject,
      html: emailHtml,
      bcc: bccEmails.length > 0 ? bccEmails : undefined,
      category: 'Order Confirmation',
      inlineLogo: true,
      inlineAppBadge: true,
    });

    const successStatus: EmailStatusInfo = {
      status: 'sent',
      attempts: attemptStatus.attempts,
      lastAttempt: new Date(),
      error: undefined,
      messageId: result.messageId,
    };

    // Update status to 'sent' on success
    await updateOrderEmailStatus(order.orderId, successStatus);

    console.log(`${logPrefix} ${functionName} - Order confirmation email sent successfully:`, {
      orderId: order.orderId,
      messageId: result.messageId,
      to: email,
      bcc: bccEmails.length > 0 ? bccEmails : undefined,
      status: order.status,
      totalAmount: order.totalPaid,
      attempts: successStatus.attempts,
    });

    // Track email sent event
    if (result.messageId && emailProvider === 'resend') {
      try {
        await emailAnalytics.trackEmailSent(
          result.messageId,
          'order_confirmation' as EmailType,
          email,
          order.orderId,
          order.user, // User ID if available
          subject,
          fromEmail
        );
      } catch (analyticsError) {
        console.error(`${logPrefix} ${functionName} - Failed to track email analytics:`, analyticsError);
        // Don't fail the email send if analytics tracking fails
      }
    }

    return {
      success: true,
      messageId: result.messageId,
      statusInfo: successStatus
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} ${functionName} - Failed to send order confirmation email:`, {
      orderId: order.orderId,
      error: errorMessage,
      stack: error instanceof Error ? error.stack : undefined,
      customerEmail: order.customerInfo?.email,
      isConfigured,
      attempt: baseStatus.attempts + 1,
    });

    const errorStatus: EmailStatusInfo = {
      status: baseStatus.attempts + 1 >= MAX_RETRY_ATTEMPTS ? 'failed' : 'retrying',
      attempts: baseStatus.attempts + 1,
      lastAttempt: new Date(),
      error: errorMessage,
    };

    // Update status to 'failed' or 'retrying'
    await updateOrderEmailStatus(order.orderId, errorStatus);

    return {
      success: false,
      error: errorMessage,
      statusInfo: errorStatus,
    };
  } finally {
    // Hand the send lock back (on success the status is already 'sent', so nobody can claim it again;
    // on failure this lets the retry job take over)
    if (holdsSendLock && ordersCollection) {
      try {
        await releaseConfirmationEmailLock(ordersCollection, order.orderId);
      } catch (releaseError) {
        console.warn(`${logPrefix} ${functionName} - Could not release the send lock for order ${order.orderId} (it expires on its own):`, releaseError);
      }
    }
  }
}

async function updateOrderPaymentFailedEmailStatus(
  orderId: string,
  statusInfo: EmailStatusInfo
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db } = await import('@/lib/server/db');
    const result = await db.updateOne(
      'orders',
      { orderId },
      {
        $set: {
          paymentFailedEmailStatus: statusInfo,
          updatedAt: new Date(),
        },
      }
    );

    if (!result.success) {
      console.error(`${logPrefix} Failed to update payment failed email status for order ${orderId}:`, result.error);
      return { success: false, error: result.error };
    }

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} Exception updating payment failed email status for order ${orderId}:`, error);
    return { success: false, error: errorMessage };
  }
}

/**
 * Send payment failed email when Stripe payment does not succeed
 */
export async function sendPaymentFailedEmail(
  order: Order,
  failureReason?: string
): Promise<{ success: boolean; error?: string; messageId?: string; statusInfo?: EmailStatusInfo; skipped?: boolean }> {
  const functionName = 'sendPaymentFailedEmail';

  const currentStatus: EmailStatusInfo = order.paymentFailedEmailStatus || {
    status: 'pending',
    attempts: 0,
    lastAttempt: undefined,
    error: undefined,
    messageId: undefined,
  };

  if (currentStatus.status === 'sent') {
    console.log(`${logPrefix} ${functionName} - Payment failed email already sent for order: ${order.orderId}`);
    return { success: true, statusInfo: currentStatus, skipped: true };
  }

  try {
    if (!isConfigured) {
      console.warn(`${logPrefix} ${functionName} - Email service not configured, skipping payment failed email`);
      const skippedStatus: EmailStatusInfo = {
        ...currentStatus,
        status: 'failed',
        lastAttempt: new Date(),
        error: 'Email service not configured',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderPaymentFailedEmailStatus(order.orderId, skippedStatus);
      return { success: false, error: 'Email service not configured', statusInfo: skippedStatus };
    }

    if (!order.orderId || !order.customerInfo?.email) {
      const errorStatus: EmailStatusInfo = {
        ...currentStatus,
        status: 'failed',
        lastAttempt: new Date(),
        error: 'Missing required order data for email send',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderPaymentFailedEmailStatus(order.orderId, errorStatus);
      return {
        success: false,
        error: 'Missing required order data for email send',
        statusInfo: errorStatus,
      };
    }

    const email = order.customerInfo.email;
    const subject = getPaymentFailedEmailSubject(order);
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email)) {
      const errorStatus: EmailStatusInfo = {
        ...currentStatus,
        status: 'failed',
        lastAttempt: new Date(),
        error: 'Invalid customer email format',
        attempts: currentStatus.attempts + 1,
      };
      await updateOrderPaymentFailedEmailStatus(order.orderId, errorStatus);
      return {
        success: false,
        error: 'Invalid customer email format',
        statusInfo: errorStatus,
      };
    }

    const attemptStatus: EmailStatusInfo = {
      ...currentStatus,
      status: currentStatus.attempts > 0 ? 'retrying' : 'pending',
      lastAttempt: new Date(),
      attempts: currentStatus.attempts + 1,
    };

    await updateOrderPaymentFailedEmailStatus(order.orderId, attemptStatus);

    const emailHtml = getPaymentFailedEmailTemplate(order, failureReason);
    if (!emailHtml.trim()) {
      throw new Error('Email template is empty');
    }

    const result = await sendTransactionalEmail({
      to: [email],
      subject,
      html: emailHtml,
      category: 'Payment Failed',
      inlineLogo: true,
    });

    const successStatus: EmailStatusInfo = {
      status: 'sent',
      attempts: attemptStatus.attempts,
      lastAttempt: new Date(),
      error: undefined,
      messageId: result.messageId,
    };

    await updateOrderPaymentFailedEmailStatus(order.orderId, successStatus);

    if (result.messageId && emailProvider === 'resend') {
      try {
        await emailAnalytics.trackEmailSent(
          result.messageId,
          'payment_failed' as EmailType,
          email,
          order.orderId,
          order.user,
          subject,
          fromEmail
        );
      } catch (analyticsError) {
        console.error(`${logPrefix} ${functionName} - Failed to track email analytics:`, analyticsError);
      }
    }

    return {
      success: true,
      messageId: result.messageId,
      statusInfo: successStatus,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} ${functionName} - Failed to send payment failed email:`, {
      orderId: order.orderId,
      error: errorMessage,
      customerEmail: order.customerInfo?.email,
    });

    const errorStatus: EmailStatusInfo = {
      status: currentStatus.attempts + 1 >= MAX_RETRY_ATTEMPTS ? 'failed' : 'retrying',
      attempts: currentStatus.attempts + 1,
      lastAttempt: new Date(),
      error: errorMessage,
    };

    await updateOrderPaymentFailedEmailStatus(order.orderId, errorStatus);

    return {
      success: false,
      error: errorMessage,
      statusInfo: errorStatus,
    };
  }
}

/**
 * Send password reset confirmation email
 */
export async function sendPasswordResetConfirmation(
  email: string
): Promise<{ success: boolean; error?: string }> {
  const functionName = 'sendPasswordResetConfirmation';
  console.log(`${logPrefix} ${functionName} - Starting email send to: ${email}`);

  try {
    // Check configuration
    if (!isConfigured) {
      console.warn(`${logPrefix} ${functionName} - Email service not configured, skipping send to: ${email}`);
      return { success: true }; // Graceful fallback
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      console.error(`${logPrefix} ${functionName} - Invalid email format: ${email}`);
      return {
        success: false,
        error: 'Invalid email format',
      };
    }

    console.log(`${logPrefix} ${functionName} - Sending password reset confirmation email to: ${email}`);

    const result = await sendTransactionalEmail({
      to: [email],
      subject: 'Password Reset Successful - NikFoods',
      html: getPasswordResetConfirmationTemplate(),
      category: 'Password Reset Confirmation',
      inlineLogo: true,
    });

    console.log(`${logPrefix} ${functionName} - Password reset confirmation email sent successfully:`, {
      messageId: result.messageId,
      to: email,
    });

    // Track email sent event
    if (result.messageId && emailProvider === 'resend') {
      try {
        await emailAnalytics.trackEmailSent(
          result.messageId,
          'password_reset_confirmation' as EmailType,
          email,
          undefined, // No order ID for password reset
          undefined, // No user ID available
          'Password Reset Successful - NikFoods',
          fromEmail
        );
      } catch (analyticsError) {
        console.error(`${logPrefix} ${functionName} - Failed to track email analytics:`, analyticsError);
        // Don't fail the email send if analytics tracking fails
      }
    }

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`${logPrefix} ${functionName} - Failed to send password reset confirmation to ${email}:`, {
      error: errorMessage,
      stack: error instanceof Error ? error.stack : undefined,
      email: email,
      isConfigured,
    });

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Get password reset email HTML template
 */
function getPasswordResetEmailTemplate(otp: string): string {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>Reset Your Password</title>
    </head>
    <body style="margin: 0; padding: 0; font-family: 'Arial', sans-serif; background-color: #f5f5f5;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f5f5; padding: 40px 20px;">
        <tr>
          <td align="center">
            <table width="600" cellpadding="0" cellspacing="0" bgcolor="#FFFBF5" style="background-color: #FFFBF5; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.1);">
              <!-- Logo -->
              <tr>
                <td height="5" bgcolor="#F89C35" style="height: 5px; line-height: 5px; font-size: 1px; background-color: #F89C35;">&nbsp;</td>
              </tr>
              <tr>
                <td align="center" bgcolor="#1E1409" style="background-color: #1E1409; padding: 18px 40px;">
                  <img src="cid:${EMAIL_LOGO_CID}" alt="NikFoods" width="170" style="display: block; border: 0; width: 170px; height: auto; max-width: 100%; margin: 0 auto; font-family: Arial, sans-serif; font-size: 28px; font-weight: 800; color: #F89C35;">
                </td>
              </tr>


              <!-- Content -->
              <tr>
                <td bgcolor="#FFFBF5" style="background-color: #FFFBF5; padding: 40px;">
                  <h2 style="margin: 0 0 20px 0; color: #1A1106; font-size: 24px; font-weight: 700;">Reset Your Password</h2>

                  <p style="margin: 0 0 30px 0; color: #666666; font-size: 16px; line-height: 1.6;">
                    You recently requested to reset your password for your NikFoods account. Use the verification code below to complete the process:
                  </p>

                  <!-- OTP Box -->
                  <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 30px;">
                    <tr>
                      <td align="center">
                        <table cellpadding="0" cellspacing="0" style="border-collapse: separate;">
                          <tr>
                            <td align="center" bgcolor="#FFF1DC" style="background-color: #FFF1DC; border: 3px solid #FF9F0D; border-radius: 12px; padding: 24px 48px;">
                              <p style="margin: 0; color: #8A6A3B; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">Verification Code</p>
                              <p style="margin: 8px 0 0 0; color: #C26A00; font-size: 48px; font-weight: 800; letter-spacing: 8px; font-family: 'Courier New', monospace;">${otp}</p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>

                  <p style="margin: 0 0 20px 0; color: #666666; font-size: 16px; line-height: 1.6;">
                    This code will expire in <strong>10 minutes</strong>. If you didn't request a password reset, you can safely ignore this email.
                  </p>

                  <!-- Warning Box -->
                  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFF4E4" style="margin: 30px 0; background-color: #FFF4E4; border-left: 4px solid #FFB82E; border-radius: 8px;">
                    <tr>
                      <td style="padding: 16px;">
                        <p style="margin: 0; color: #996B00; font-size: 14px; line-height: 1.5;">
                          <strong>Security Tip:</strong> Never share this code with anyone. NikFoods staff will never ask for your verification code.
                        </p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>

              <!-- Footer -->
              <tr>
                <td bgcolor="#f9f9f9" style="background-color: #f9f9f9; padding: 30px; text-align: center; border-top: 1px solid #eeeeee;">
                  <p style="margin: 0 0 10px 0; color: #999999; font-size: 14px;">
                    © ${new Date().getFullYear()} NikFoods. All rights reserved.
                  </p>
                  <p style="margin: 0; color: #999999; font-size: 12px;">
                    Authentic Indian food delivered to your doorstep
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * Validate email template HTML
 */
function validateEmailTemplate(html: string, templateName: string): { isValid: boolean; error?: string; size: number } {
  if (!html || html.trim().length === 0) {
    return { isValid: false, error: `${templateName} template is empty`, size: 0 };
  }

  if (html.length > 500000) { // 500KB limit
    return { isValid: false, error: `${templateName} template is too large (${html.length} chars)`, size: html.length };
  }

  // Basic HTML validation
  if (!html.includes('<!DOCTYPE html>') || !html.includes('</html>')) {
    return { isValid: false, error: `${templateName} template has invalid HTML structure`, size: html.length };
  }

  return { isValid: true, size: html.length };
}


/**
 * Get password reset confirmation email HTML template
 */
function getPasswordResetConfirmationTemplate(): string {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>Password Reset Successful</title>
    </head>
    <body style="margin: 0; padding: 0; font-family: 'Arial', sans-serif; background-color: #f5f5f5;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f5f5; padding: 40px 20px;">
        <tr>
          <td align="center">
            <table width="600" cellpadding="0" cellspacing="0" bgcolor="#FFFBF5" style="background-color: #FFFBF5; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.1);">
              <!-- Logo -->
              <tr>
                <td height="5" bgcolor="#F89C35" style="height: 5px; line-height: 5px; font-size: 1px; background-color: #F89C35;">&nbsp;</td>
              </tr>
              <tr>
                <td align="center" bgcolor="#1E1409" style="background-color: #1E1409; padding: 18px 40px;">
                  <img src="cid:${EMAIL_LOGO_CID}" alt="NikFoods" width="170" style="display: block; border: 0; width: 170px; height: auto; max-width: 100%; margin: 0 auto; font-family: Arial, sans-serif; font-size: 28px; font-weight: 800; color: #F89C35;">
                </td>
              </tr>

              <!-- Header -->
              <tr>
                <td bgcolor="#4CAF50" style="background: linear-gradient(135deg, #4CAF50 0%, #45A049 100%); background-color: #4CAF50; padding: 30px 40px; text-align: center;">
                  <h1 style="margin: 0; color: #ffffff; font-size: 32px; font-weight: 700;">✓ Success!</h1>
                </td>
              </tr>

              <!-- Content -->
              <tr>
                <td bgcolor="#FFFBF5" style="background-color: #FFFBF5; padding: 40px;">
                  <h2 style="margin: 0 0 20px 0; color: #1A1106; font-size: 24px; font-weight: 700;">Password Reset Successful</h2>

                  <p style="margin: 0 0 20px 0; color: #666666; font-size: 16px; line-height: 1.6;">
                    Your password has been successfully reset. You can now log in to your NikFoods account with your new password.
                  </p>

                  <p style="margin: 0 0 30px 0; color: #666666; font-size: 16px; line-height: 1.6;">
                    If you didn't make this change or believe an unauthorized person has accessed your account, please contact our support team immediately.
                  </p>

                  <!-- Security Tips -->
                  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#F0F9FF" style="margin: 30px 0; background-color: #F0F9FF; border-left: 4px solid #2196F3; border-radius: 8px;">
                    <tr>
                      <td style="padding: 20px;">
                        <p style="margin: 0 0 12px 0; color: #1A1106; font-size: 16px; font-weight: 600;">
                          Security Tips:
                        </p>
                        <ul style="margin: 0; padding-left: 20px; color: #0066B2; font-size: 14px; line-height: 1.8;">
                          <li>Use a unique password that you don't use for other accounts</li>
                          <li>Enable two-factor authentication for added security</li>
                          <li>Never share your password with anyone</li>
                          <li>Update your password regularly</li>
                        </ul>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>

              <!-- Footer -->
              <tr>
                <td bgcolor="#f9f9f9" style="background-color: #f9f9f9; padding: 30px; text-align: center; border-top: 1px solid #eeeeee;">
                  <p style="margin: 0 0 10px 0; color: #999999; font-size: 14px;">
                    © ${new Date().getFullYear()} NikFoods. All rights reserved.
                  </p>
                  <p style="margin: 0; color: #999999; font-size: 12px;">
                    Authentic Indian food delivered to your doorstep
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}
