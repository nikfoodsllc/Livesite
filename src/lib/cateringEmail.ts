import { Resend } from 'resend';
import { MailtrapClient } from 'mailtrap';
import { getCateringRequestEmailSubject, getCateringRequestEmailTemplate, type CateringRequestEmailInfo } from '@/templates/cateringRequest';
import { EMAIL_LOGO_CID, EMAIL_LOGO_FILENAME, EMAIL_LOGO_PNG_BASE64 } from '@/lib/emailLogo';
import { markTestSubject } from '@/lib/emailSubject';
import { isTestSite } from '@/lib/siteUrl';

/**
 * The team email about a new catering request. Its own small sender (like the stock emails), so customer emails in lib/email.ts
 * are not touched. Goes to CATERING_EMAIL (comma separated), or support@nikfoods.com when unset. The customer gets no email.
 */
type SendResult = { success: boolean; error?: string };

export const CATERING_DEFAULT_TO = 'support@nikfoods.com';

export function cateringRecipients(env: Record<string, string | undefined> = process.env): string[] {
  const list = (env.CATERING_EMAIL || CATERING_DEFAULT_TO).split(',').map((e) => e.trim()).filter(Boolean);
  return list.length > 0 ? list : [CATERING_DEFAULT_TO];
}

/** The admin's Catering page (the test admin when this is the test site). */
export function adminCateringUrl(requestNo: string, env: Record<string, string | undefined> = process.env): string {
  const base = (env.ADMIN_URL || (isTestSite(env) ? 'https://nikfoodsadmin-dev.vercel.app' : 'https://nikfoodsadmin.vercel.app')).replace(/\/+$/, '');
  return `${base}/admin/catering?request=${encodeURIComponent(requestNo)}`;
}

/** Sends the team email. Never throws. */
export async function sendCateringRequestEmail(info: CateringRequestEmailInfo): Promise<SendResult> {
  try {
    const recipients = cateringRecipients();
    const subject = markTestSubject(getCateringRequestEmailSubject(info));
    const html = getCateringRequestEmailTemplate(info);
    const logo = Buffer.from(EMAIL_LOGO_PNG_BASE64, 'base64');

    if (process.env.EMAIL_PROVIDER === 'mailtrap') {
      const token = process.env.MAILTRAP_API_TOKEN;
      if (!token) return { success: false, error: 'Email service not configured' };
      const useSandbox = process.env.MAILTRAP_USE_SANDBOX === 'true';
      const inbox = process.env.MAILTRAP_INBOX_ID ? Number(process.env.MAILTRAP_INBOX_ID) : undefined;
      if (useSandbox && !inbox) return { success: false, error: 'Email service not configured' };
      const client = new MailtrapClient({ token, sandbox: useSandbox, testInboxId: useSandbox ? inbox : undefined });
      for (const recipient of recipients) {
        await client.send({
          from: { email: process.env.MAILTRAP_FROM_EMAIL || 'hello@demomailtrap.co', name: process.env.MAILTRAP_FROM_NAME || 'Nikfoods Test' },
          to: [{ email: recipient }],
          subject,
          html,
          category: 'Catering request',
          attachments: [{ filename: EMAIL_LOGO_FILENAME, type: 'image/png', content: logo, disposition: 'inline', content_id: EMAIL_LOGO_CID }],
        });
      }
      return { success: true };
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return { success: false, error: 'Email service not configured' };
    const resend = new Resend(apiKey);
    let first = true;
    for (const recipient of recipients) {
      if (!first) await new Promise((resolve) => setTimeout(resolve, 700)); // Resend allows about 2 sends a second
      first = false;
      const result = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || '"Nikfoods" <no-reply@nikfoods-email.synngular.com>',
        to: [recipient],
        // the team can press Reply to answer the customer
        ...(info.contact.email ? { replyTo: info.contact.email } : {}),
        subject,
        html,
        attachments: [{ filename: EMAIL_LOGO_FILENAME, contentType: 'image/png', content: logo, contentId: EMAIL_LOGO_CID }],
      });
      if (result.error) return { success: false, error: result.error.message };
    }
    return { success: true };
  } catch (error) {
    console.error('[catering] Could not send the team email', error instanceof Error ? error.message : error);
    return { success: false, error: error instanceof Error ? error.message : 'Email failed' };
  }
}
