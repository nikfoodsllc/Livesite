import { ObjectId } from 'mongodb';
import { db } from '@/lib/server/db';
import { abandonedAlertRecipients, adminAbandonedUrl, sendAbandonedAlertEmail } from '@/lib/abandonedAlertEmail';
import type { AbandonedAlertInfo } from '@/templates/abandonedAlert';
import type { CheckoutDraft, DraftItem } from '@/lib/server/checkoutDrafts';

/**
 * "Admin Alert - Abandoned Checkout": an email to the team for each checkout left without paying, with the customer's phone, email,
 * address and cart, so someone can reach out at once. Run every 5 minutes with the cart reminders (/api/cron/cart-reminders).
 *
 * Switch ABANDONED_ALERT = on (default) | dry (only counts) | off.
 * Rules: an open checkout (no successful payment), untouched for 10 minutes (the Abandoned Checkout page's wait), no older than
 * 24 hours, not dismissed; only the customer's newest open checkout; one alert per checkout, and none for the same customer within
 * 12 hours (a customer who keeps changing the cart makes a new checkout each time). What happened is written on the checkout
 * (`adminAlert`), claimed first so two runs can never both send.
 */
const COLLECTION = 'checkoutDrafts';
export const ALERT_AFTER_MINUTES = 10;
export const ALERT_MAX_AGE_HOURS = 24;
export const ALERT_GAP_HOURS = 12;
const MAX_PER_RUN = 10;

export type AlertMode = 'off' | 'dry' | 'on';
export function alertMode(env: Record<string, string | undefined> = process.env): AlertMode {
  const v = (env.ABANDONED_ALERT ?? '').trim().toLowerCase();
  return v === 'off' || v === 'dry' ? v : 'on';
}

export type AlertDraft = Pick<CheckoutDraft, 'paymentIntentId' | 'userId' | 'customer' | 'status' | 'orderId' | 'dismissedAt' | 'lastActivityAt' | 'items' | 'itemCount' | 'total' | 'zip'> & {
  _id?: ObjectId;
  appPlatform?: 'ios' | 'android';
  adminAlert?: { status?: string; claimedAt?: Date; sentAt?: Date };
};

const personKey = (d: Pick<AlertDraft, 'userId' | 'customer'>) => (d.userId ? `u:${d.userId}` : `e:${(d.customer?.email ?? '').toLowerCase()}`);

/** Which checkouts to alert about now (pure, so it can be tested). `recent` = people alerted in the last ALERT_GAP_HOURS. */
export function pickAlertTargets(drafts: AlertDraft[], now: Date, recent: Set<string>): AlertDraft[] {
  const newest = new Map<string, AlertDraft>();
  for (const d of drafts) {
    if (d.status !== 'open') continue;
    const seen = newest.get(personKey(d));
    if (!seen || new Date(d.lastActivityAt).getTime() > new Date(seen.lastActivityAt).getTime()) newest.set(personKey(d), d);
  }
  const out: AlertDraft[] = [];
  for (const d of newest.values()) {
    const age = now.getTime() - new Date(d.lastActivityAt).getTime();
    if (age < ALERT_AFTER_MINUTES * 60_000 || age > ALERT_MAX_AGE_HOURS * 3_600_000) continue;
    if (d.dismissedAt || d.adminAlert) continue;
    if (!d.customer?.phone && !d.customer?.email) continue;
    if (!d.items || d.items.length === 0) continue;
    if (recent.has(personKey(d))) continue;
    out.push(d);
  }
  return out.sort((a, b) => new Date(a.lastActivityAt).getTime() - new Date(b.lastActivityAt).getTime());
}

/** "Left 12 minutes ago (8:41 PM)" in Pacific time */
export function leftText(last: Date, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - last.getTime()) / 60_000));
  const ago = mins < 60 ? `${mins} minute${mins === 1 ? '' : 's'} ago` : `${Math.floor(mins / 60)} h ${mins % 60} min ago`;
  const clock = last.toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
  return `Left ${ago} (${clock})`;
}

const formatPhone = (p?: string) => {
  const d = (p ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p ?? '').trim();
};

interface Where {
  lines: string[];
  gateCode?: string;
  instructions?: string;
  phone?: string;
}

/** The address: the one on the order when they pressed Pay, else the customer's default (or newest) saved address. */
async function addressFor(d: AlertDraft): Promise<{ where: Where; reason?: string }> {
  if (d.orderId) {
    const order = await (await db.getCollectionForOperations('orders')).findOne({ orderId: d.orderId }, { projection: { address: 1, customer: 1, paymentError: 1 } });
    const a = order?.address as { street?: string; apartment?: string; city?: string; state?: string; zipCode?: string; entrance?: string; floor?: string } | undefined;
    const pe = order?.paymentError as { message?: string; declineCode?: string; code?: string } | undefined;
    const reason = pe ? [pe.message, pe.declineCode && pe.declineCode !== pe.code ? `(${pe.declineCode.replace(/_/g, ' ')})` : ''].filter(Boolean).join(' ') : undefined;
    if (a?.street) {
      const street = a.street.trim();
      // street often already holds "city, WA zip, USA"
      const cityLine = /\d{5}/.test(street) ? '' : [a.city, [a.state, a.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
      return {
        where: { lines: [street + (a.apartment ? `, ${a.apartment}` : ''), cityLine].filter(Boolean), gateCode: a.entrance || undefined, instructions: a.floor || undefined, phone: (order?.customer as { phone?: string })?.phone },
        reason,
      };
    }
    if (reason) return { where: { lines: [] }, reason };
  }
  if (!d.userId) return { where: { lines: [] } };
  const users = [d.userId, ...(ObjectId.isValid(d.userId) ? [new ObjectId(d.userId)] : [])];
  const addr = await (await db.getCollectionForOperations('addresses'))
    .find({ user: { $in: users } } as never)
    .sort({ isDefault: -1, updatedAt: -1, createdAt: -1 })
    .limit(1)
    .next();
  if (!addr) return { where: { lines: [] } };
  const a = addr as unknown as { street_address?: string; apartment?: string; city?: string; postal_code?: string; entrance?: string; floor?: string; phone?: string };
  const street = (a.street_address ?? '').trim();
  const cityLine = /\d{5}/.test(street) ? '' : [a.city, ['WA', a.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return { where: { lines: [street + (a.apartment ? `, ${a.apartment}` : ''), cityLine].filter(Boolean), gateCode: a.entrance || undefined, instructions: a.floor || undefined, phone: a.phone } };
}

export async function buildAlertInfo(d: AlertDraft, now: Date): Promise<AbandonedAlertInfo> {
  const { where, reason } = await addressFor(d);
  let phone = d.customer?.phone || where.phone || '';
  if (!phone && d.userId && ObjectId.isValid(d.userId)) {
    const user = await (await db.getCollectionForOperations('users')).findOne({ _id: new ObjectId(d.userId) }, { projection: { phone: 1 } });
    phone = String(user?.phone ?? '');
  }
  return {
    name: d.customer?.name?.trim() || '',
    phone: formatPhone(phone),
    email: d.customer?.email?.trim() || '',
    addressLines: where.lines.length ? where.lines : d.zip ? [`Zip ${d.zip} (no full address saved)`] : [],
    gateCode: where.gateCode,
    instructions: where.instructions,
    status: d.orderId ? 'Pressed Pay, payment did not go through' : 'Left checkout without pressing Pay',
    reason,
    channel: d.appPlatform === 'ios' ? 'iPhone app' : d.appPlatform === 'android' ? 'Android app' : 'Website',
    leftText: leftText(new Date(d.lastActivityAt), now),
    total: Number(d.total) || 0,
    itemCount: Number(d.itemCount) || (d.items ?? []).reduce((n, i) => n + (Number(i.quantity) || 0), 0),
    items: (d.items ?? []).map((i: DraftItem) => ({ date: i.date, name: i.name, quantity: i.quantity, lineTotal: i.lineTotal, portion: i.portion, spice: i.spice, eco: i.eco, choices: i.choices, note: i.note })),
    adminUrl: adminAbandonedUrl(),
  };
}

export interface AlertRunResult {
  mode: AlertMode;
  recipients: number;
  checked: number;
  eligible: number;
  sent: number;
  failed: number;
}

export async function runAbandonedAlerts(now: Date = new Date()): Promise<AlertRunResult> {
  const mode = alertMode();
  const recipients = abandonedAlertRecipients();
  const result: AlertRunResult = { mode, recipients: recipients.length, checked: 0, eligible: 0, sent: 0, failed: 0 };
  if (mode === 'off') return result;
  const collection = await db.getCollectionForOperations<AlertDraft & Record<string, unknown>>(COLLECTION);
  const since = new Date(now.getTime() - ALERT_MAX_AGE_HOURS * 3_600_000);
  const drafts = await collection
    .find({ status: 'open', lastActivityAt: { $gte: since } } as never, {
      projection: { paymentIntentId: 1, userId: 1, customer: 1, status: 1, orderId: 1, dismissedAt: 1, lastActivityAt: 1, items: 1, itemCount: 1, total: 1, zip: 1, appPlatform: 1, adminAlert: 1 },
    })
    .sort({ lastActivityAt: -1 })
    .limit(500)
    .toArray();
  result.checked = drafts.length;
  const gapSince = new Date(now.getTime() - ALERT_GAP_HOURS * 3_600_000);
  const alerted = await collection
    .find({ 'adminAlert.claimedAt': { $gte: gapSince }, 'adminAlert.status': { $ne: 'failed' } } as never, { projection: { userId: 1, customer: 1 } })
    .limit(2000)
    .toArray();
  const recent = new Set(alerted.map(personKey));
  const targets = pickAlertTargets(drafts as AlertDraft[], now, recent);
  result.eligible = targets.length;
  if (mode === 'dry' || recipients.length === 0) return result;

  for (const d of targets.slice(0, MAX_PER_RUN)) {
    const claimed = await collection.updateOne({ _id: d._id, adminAlert: { $exists: false } } as never, { $set: { adminAlert: { status: 'claimed', claimedAt: now } } } as never);
    if (claimed.modifiedCount === 0) continue;
    const sent = await sendAbandonedAlertEmail(await buildAlertInfo(d, now), recipients);
    await collection.updateOne(
      { _id: d._id } as never,
      sent.success
        ? ({ $set: { 'adminAlert.status': 'sent', 'adminAlert.sentAt': new Date(), 'adminAlert.messageId': sent.messageId ?? null } } as never)
        : ({ $set: { 'adminAlert.status': 'failed', 'adminAlert.error': String(sent.error ?? 'Email failed').slice(0, 200) } } as never)
    );
    if (sent.success) result.sent += 1;
    else result.failed += 1;
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  return result;
}
