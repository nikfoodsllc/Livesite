import { Resend } from 'resend';
import { MailtrapClient } from 'mailtrap';
import { ABANDONED_ALERT_SUBJECT, getAbandonedAlertEmailTemplate, type AbandonedAlertInfo } from '@/templates/abandonedAlert';
import { EMAIL_LOGO_CID, EMAIL_LOGO_FILENAME, EMAIL_LOGO_PNG_BASE64 } from '@/lib/emailLogo';
import { markTestSubject } from '@/lib/emailSubject';
import { isTestSite } from '@/lib/siteUrl';

/**
 * The team's "Admin Alert - Abandoned Checkout" email. Its own small sender (like the stock alert) so the customer emails are not
 * touched. Goes to ABANDONED_ALERT_EMAIL (comma separated), else support@nikfoods.com. On the test site it goes ONLY to
 * ABANDONED_ALERT_EMAIL (nothing when unset), so test checkouts never reach the real team inbox.
 */
export const ABANDONED_ALERT_DEFAULT_TO = 'support@nikfoods.com';

export function abandonedAlertRecipients(env: Record<string, string | undefined> = process.env): string[] {
  const list = (env.ABANDONED_ALERT_EMAIL ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  if (list.length > 0) return list;
  return isTestSite(env) ? [] : [ABANDONED_ALERT_DEFAULT_TO];
}

export function adminAbandonedUrl(env: Record<string, string | undefined> = process.env): string {
  const base = (env.ADMIN_URL || (isTestSite(env) ? 'https://nikfoodsadmin-dev.vercel.app' : 'https://nikfoodsadmin.vercel.app')).replace(/\/+$/, '');
  return `${base}/admin/abandoned-checkouts`;
}

export async function sendAbandonedAlertEmail(info: AbandonedAlertInfo, recipients: string[]): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    if (recipients.length === 0) return { success: false, error: 'No recipients' };
    const subject = markTestSubject(ABANDONED_ALERT_SUBJECT);
    const html = getAbandonedAlertEmailTemplate(info);
    const logo = Buffer.from(EMAIL_LOGO_PNG_BASE64, 'base64');
    if (process.env.EMAIL_PROVIDER === 'mailtrap') {
      const token = process.env.MAILTRAP_API_TOKEN;
      if (!token) return { success: false, error: 'Email service not configured' };
      const useSandbox = process.env.MAILTRAP_USE_SANDBOX === 'true';
      const inbox = process.env.MAILTRAP_INBOX_ID ? Number(process.env.MAILTRAP_INBOX_ID) : undefined;
      if (useSandbox && !inbox) return { success: false, error: 'Email service not configured' };
      const client = new MailtrapClient({ token, sandbox: useSandbox, testInboxId: useSandbox ? inbox : undefined });
      let id: string | undefined;
      for (const recipient of recipients) {
        const r = await client.send({
          from: { email: process.env.MAILTRAP_FROM_EMAIL || 'hello@demomailtrap.co', name: process.env.MAILTRAP_FROM_NAME || 'Nikfoods Test' },
          to: [{ email: recipient }],
          subject,
          html,
          category: 'Abandoned checkout alert',
          attachments: [{ filename: EMAIL_LOGO_FILENAME, type: 'image/png', content: logo, disposition: 'inline', content_id: EMAIL_LOGO_CID }],
        });
        id = id ?? r.message_ids[0];
      }
      return { success: true, messageId: id };
    }
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return { success: false, error: 'Email service not configured' };
    const resend = new Resend(apiKey);
    let id: string | undefined;
    let first = true;
    for (const recipient of recipients) {
      if (!first) await new Promise((resolve) => setTimeout(resolve, 700)); // Resend allows about 2 sends a second
      first = false;
      const result = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || '"Nikfoods" <no-reply@nikfoods-email.synngular.com>',
        to: [recipient],
        subject,
        html,
        attachments: [{ filename: EMAIL_LOGO_FILENAME, contentType: 'image/png', content: logo, contentId: EMAIL_LOGO_CID }],
      });
      if (result.error) return { success: false, error: result.error.message };
      id = id ?? result.data?.id;
    }
    return { success: true, messageId: id };
  } catch (error) {
    console.error('[abandoned-alert] Could not send the email', error instanceof Error ? error.message : error);
    return { success: false, error: error instanceof Error ? error.message : 'Email failed' };
  }
}
