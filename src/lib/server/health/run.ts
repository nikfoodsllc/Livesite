import { Resend } from 'resend';
import { db } from '@/lib/server/db';
import { isTestSite } from '@/lib/siteUrl';
import { markTestSubject } from '@/lib/emailSubject';
import { ALL_CHECKS, HOURLY_CHECKS } from './checks';
import { nextState, type CheckResult, type CheckState, type HealthAction } from './rules';
import { healthAlertEmail } from './email';

/**
 * Runs every health check (cron /api/cron/health-check, every 15 minutes), saves each check's state in the collection
 * healthChecks, and emails the team when something breaks, every 12 hours while it stays broken, and when it works again.
 * Emails go to HEALTH_ALERT_EMAIL (comma separated), else support@nikfoods.com on the real site; the test site emails only
 * HEALTH_ALERT_EMAIL (nobody when unset), so test-site problems never reach the team inbox.
 */

export const HEALTH_DEFAULT_TO = 'support@nikfoods.com';
const HOUR_MS = 3_600_000;

type Env = Record<string, string | undefined>;

export function healthRecipients(env: Env = process.env): string[] {
  const list = (env.HEALTH_ALERT_EMAIL ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  if (list.length > 0) return list;
  return isTestSite(env) ? [] : [HEALTH_DEFAULT_TO];
}

export interface HealthRunResult {
  checks: Array<CheckResult & { action: HealthAction; since: string }>;
  emailed: boolean;
  emailError?: string;
}

/** `sendEmails: false` runs the checks and saves the states without emailing anyone (used by the admin "check now"). */
export async function runHealthChecks(options: { sendEmails?: boolean; now?: Date } = {}): Promise<HealthRunResult> {
  const now = options.now ?? new Date();
  let col;
  let previous: Map<string, CheckState>;
  try {
    col = await db.getCollectionForOperations<CheckState & { _id: string }>('healthChecks');
    previous = new Map((await col.find({}).toArray()).map((d) => [d._id, d as CheckState]));
  } catch (error) {
    return databaseDown(error, options.sendEmails !== false, now);
  }
  // forget checks that no longer exist
  await col.deleteMany({ _id: { $nin: ALL_CHECKS.map((c) => c.key) } } as never);

  const results = await Promise.all(
    ALL_CHECKS.map(async ({ key, run }): Promise<CheckResult> => {
      const prev = previous.get(key);
      // checks that cost money per call run once an hour, unless they are failing (then every run, to see recovery quickly)
      if (HOURLY_CHECKS.has(key) && prev && prev.status === 'ok' && now.getTime() - new Date(prev.lastCheckedAt).getTime() < HOUR_MS - 60_000) {
        return { key, label: prev.label, status: prev.status, detail: prev.detail, skipped: true };
      }
      return run();
    }),
  );

  const out: HealthRunResult['checks'] = [];
  const toEmail: Array<{ result: CheckResult; action: Exclude<HealthAction, null>; since: Date }> = [];
  for (const result of results) {
    const prev = previous.get(result.key) ?? null;
    if (result.skipped && prev) {
      out.push({ ...result, action: null, since: new Date(prev.since).toISOString() });
      continue;
    }
    const { state: computed, action } = nextState(prev, result, now);
    // a run without emails must not count as "the team was told": keep the alert marks as they were, so the cron still emails
    const state = options.sendEmails === false && action
      ? { ...computed, alertedStatus: prev?.alertedStatus ?? null, lastAlertAt: prev?.lastAlertAt ?? null }
      : computed;
    await col.updateOne({ _id: result.key }, { $set: state }, { upsert: true });
    out.push({ ...result, action, since: state.since.toISOString() });
    if (action) toEmail.push({ result, action, since: state.since });
  }

  if (toEmail.length === 0 || options.sendEmails === false) return { checks: out, emailed: false };
  const recipients = healthRecipients();
  if (recipients.length === 0) return { checks: out, emailed: false, emailError: 'No recipients on this site' };
  const sent = await sendHealthEmail(toEmail, recipients, now);
  if (!sent.ok) {
    // undo the "alerted" marks so the next run tries the email again
    for (const item of toEmail) {
      const prev = previous.get(item.result.key);
      await col.updateOne({ _id: item.result.key }, { $set: { alertedStatus: prev?.alertedStatus ?? null, lastAlertAt: prev?.lastAlertAt ?? null } } as never);
    }
    console.error('[health] Could not email the alert', sent.error);
  }
  return { checks: out, emailed: sent.ok, ...(sent.ok ? {} : { emailError: sent.error }) };
}

/**
 * The database cannot be reached, so no state can be read or saved: the email goes out on the first run of each hour
 * (at most once an hour) while it lasts.
 */
async function databaseDown(error: unknown, sendEmails: boolean, now: Date): Promise<HealthRunResult> {
  const detail = `The database cannot be reached: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}. The website cannot show the menu or take orders.`;
  const result: CheckResult = { key: 'mongodb', label: 'Database (MongoDB)', status: 'down', detail };
  const checks = [{ ...result, action: 'alert' as const, since: now.toISOString() }];
  if (!sendEmails || now.getMinutes() >= 15) return { checks, emailed: false };
  const recipients = healthRecipients();
  if (recipients.length === 0) return { checks, emailed: false, emailError: 'No recipients on this site' };
  const sent = await sendHealthEmail([{ result, action: 'alert', since: now }], recipients, now);
  return { checks, emailed: sent.ok, ...(sent.ok ? {} : { emailError: sent.error }) };
}

async function sendHealthEmail(
  items: Array<{ result: CheckResult; action: Exclude<HealthAction, null>; since: Date }>,
  recipients: string[],
  now: Date,
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY is not set' };
  const { subject, html, text } = healthAlertEmail(items, now);
  const resend = new Resend(apiKey);
  let first = true;
  for (const to of recipients) {
    if (!first) await new Promise((r) => setTimeout(r, 700)); // Resend allows about 2 sends a second
    first = false;
    const r = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || '"Nikfoods" <no-reply@nikfoods-email.synngular.com>',
      to: [to],
      subject: markTestSubject(subject),
      html,
      text,
    });
    if (r.error) return { ok: false, error: r.error.message };
  }
  return { ok: true };
}
