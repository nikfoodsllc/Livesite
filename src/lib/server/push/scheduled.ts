import { ObjectId } from 'mongodb';
import { db } from '@/lib/server/db';
import { pushMode } from './config';
import { MAX_SELECTED, getLatestAppVersion, sendMenuCampaign, sendSelectedCampaign, sendUpdateCampaign, type StorePlatform } from './campaigns';
import { checkText } from './templates';
import { checkSendAt, dueAction, MAX_WAITING, STUCK_AFTER_MS, type ScheduleStatus } from './scheduledRules';

/**
 * App notifications an admin writes now and the site sends later (collection pushSchedules): a menu message (everyone / chosen
 * customers) or an "update the app" notice (kind 'update', per store). An update notice goes, at its moment, to the phones that are
 * still on an older version than the newest one saved then (so people who updated in the meantime are left out).
 * The cron /api/cron/push-scheduled runs every minute and sends each one whose moment has come, through the same code as Send now
 * (so the customer's own switches, the PUSH setting and the history are the same). Each send is claimed first, so two runs never
 * send it twice; one stuck mid-send is marked failed, never sent again.
 */

export interface ScheduledRow {
  _id: string;
  title: string;
  body: string;
  sendAt: string;
  status: ScheduleStatus;
  /** everyone on the menu alerts list, or the customers the admin picked */
  audience: 'all' | 'specific';
  chosen: number;
  /** 'update' = the "new app version" notice for one store */
  kind: 'menu' | 'update';
  platform?: StorePlatform;
  by: string;
  sent?: number;
  failed?: number;
  mode?: string;
  error?: string;
}

async function col() {
  return db.getCollectionForOperations<Record<string, unknown>>('pushSchedules');
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ''));

function out(r: Record<string, unknown>): ScheduledRow {
  return {
    _id: String(r._id),
    title: String(r.title ?? ''),
    body: String(r.body ?? ''),
    sendAt: iso(r.sendAt),
    status: String(r.status ?? 'scheduled') as ScheduleStatus,
    audience: r.audience === 'specific' ? 'specific' : 'all',
    chosen: Array.isArray(r.userIds) ? r.userIds.length : 0,
    kind: r.kind === 'update' ? 'update' : 'menu',
    ...(r.kind === 'update' ? { platform: r.platform === 'android' ? 'android' : 'ios' } : {}),
    by: String(r.byName ?? ''),
    ...(typeof r.sent === 'number' ? { sent: r.sent } : {}),
    ...(typeof r.failed === 'number' ? { failed: r.failed } : {}),
    ...(r.mode ? { mode: String(r.mode) } : {}),
    ...(r.error ? { error: String(r.error) } : {}),
  };
}

/** Waiting sends (soonest first), and the ones from the last 7 days that did not go out (failed, missed, cancelled). */
export async function listScheduled(): Promise<{ waiting: ScheduledRow[]; recent: ScheduledRow[] }> {
  const c = await col();
  const waiting = await c.find({ status: { $in: ['scheduled', 'sending'] } } as never).sort({ sendAt: 1 }).limit(MAX_WAITING).toArray();
  const since = new Date(Date.now() - 7 * 86_400_000);
  const recent = await c.find({ status: { $in: ['failed', 'missed', 'cancelled'] }, updatedAt: { $gte: since } } as never).sort({ updatedAt: -1 }).limit(10).toArray();
  return { waiting: waiting.map(out), recent: recent.map(out) };
}

export async function createScheduled(input: { title: unknown; body: unknown; sendAt: unknown; userIds?: unknown; kind?: unknown; platform?: unknown; adminId: string; adminName?: string }): Promise<{ ok: true; row: ScheduledRow } | { ok: false; status: number; error: string }> {
  const text = checkText(input.title, input.body);
  if (!text.ok) return { ok: false, status: 400, error: text.error };
  const when = checkSendAt(input.sendAt);
  if (!when.ok) return { ok: false, status: 400, error: when.error };
  const isUpdate = input.kind === 'update';
  const platform: StorePlatform = input.platform === 'android' ? 'android' : 'ios';
  if (isUpdate && !(await getLatestAppVersion(platform))) return { ok: false, status: 409, error: 'Save the newest app version first.' };
  let userIds: string[] | undefined;
  if (!isUpdate && input.userIds !== undefined) {
    if (!Array.isArray(input.userIds) || input.userIds.length === 0) return { ok: false, status: 400, error: 'Choose at least one customer.' };
    userIds = [...new Set(input.userIds.map((v) => String(v ?? '').trim()).filter((v) => /^[A-Za-z0-9]{8,40}$/.test(v)))];
    if (userIds.length === 0) return { ok: false, status: 400, error: 'Choose at least one customer.' };
    if (userIds.length > MAX_SELECTED) return { ok: false, status: 400, error: `Choose at most ${MAX_SELECTED} customers at a time.` };
  }
  if (pushMode() === 'off') return { ok: false, status: 409, error: 'Notifications are switched off on this site (PUSH).' };
  const c = await col();
  if ((await c.countDocuments({ status: 'scheduled' } as never)) >= MAX_WAITING) return { ok: false, status: 409, error: `At most ${MAX_WAITING} notifications can wait at once. Cancel one first.` };
  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    title: text.title,
    body: text.body,
    sendAt: when.sendAt,
    audience: userIds ? 'specific' : 'all',
    ...(userIds ? { userIds } : {}),
    ...(isUpdate ? { kind: 'update', platform } : {}),
    status: 'scheduled' as ScheduleStatus,
    by: input.adminId,
    byName: input.adminName ?? '',
    createdAt: now,
    updatedAt: now,
  };
  await c.insertOne(doc as never);
  return { ok: true, row: out(doc as unknown as Record<string, unknown>) };
}

/** Cancels a send that has not started. */
export async function cancelScheduled(id: string, adminId: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!ObjectId.isValid(id)) return { ok: false, status: 404, error: 'Unknown scheduled notification' };
  const c = await col();
  const r = await c.updateOne({ _id: new ObjectId(id), status: 'scheduled' } as never, { $set: { status: 'cancelled', cancelledBy: adminId, cancelledAt: new Date(), updatedAt: new Date() } } as never);
  if (r.modifiedCount === 1) return { ok: true };
  const doc = await c.findOne({ _id: new ObjectId(id) } as never);
  if (!doc) return { ok: false, status: 404, error: 'Unknown scheduled notification' };
  return { ok: false, status: 409, error: doc.status === 'cancelled' ? 'It was already cancelled.' : 'It has already gone out (or is going out right now).' };
}

export interface ScheduleRunResult {
  sent: number;
  failed: number;
  missed: number;
  stuck: number;
}

/** Sends every scheduled notification whose moment has come. Never throws for one bad send; answers with counts only. */
export async function runScheduledPushes(now: Date = new Date()): Promise<ScheduleRunResult> {
  const c = await col();
  const result: ScheduleRunResult = { sent: 0, failed: 0, missed: 0, stuck: 0 };
  const stuck = await c.updateMany(
    { status: 'sending', claimedAt: { $lt: new Date(now.getTime() - STUCK_AFTER_MS) } } as never,
    { $set: { status: 'failed', error: 'The send was interrupted. It was not sent again so nobody gets it twice.', updatedAt: now } } as never
  );
  result.stuck = stuck.modifiedCount;
  for (let i = 0; i < 10; i += 1) {
    const doc = await c.findOneAndUpdate(
      { status: 'scheduled', sendAt: { $lte: now } } as never,
      { $set: { status: 'sending', claimedAt: now, updatedAt: now } } as never,
      { sort: { sendAt: 1 }, returnDocument: 'after' }
    );
    if (!doc) break;
    const id = doc._id as ObjectId;
    const finish = (set: Record<string, unknown>) => c.updateOne({ _id: id } as never, { $set: { ...set, updatedAt: new Date() } } as never);
    if (dueAction(doc.sendAt as Date, now.getTime()) === 'missed') {
      await finish({ status: 'missed', error: 'The site could not send it within 2 hours of the chosen time, so it was not sent.' });
      result.missed += 1;
      continue;
    }
    try {
      const common = { title: doc.title, body: doc.body, adminId: String(doc.by ?? ''), adminName: String(doc.byName ?? ''), scheduledId: String(id) };
      const r =
        doc.kind === 'update'
          ? await sendUpdateCampaign({ ...common, platform: doc.platform === 'android' ? 'android' : 'ios', confirmAgain: true })
          : doc.audience === 'specific'
            ? await sendSelectedCampaign({ ...common, userIds: doc.userIds })
            : await sendMenuCampaign({ ...common, confirmAgain: true });
      if (r.ok) {
        await finish({ status: 'sent', sentAt: new Date(), campaignId: r.campaignId, sent: r.summary.sent, failed: r.summary.failed, mode: r.summary.mode });
        result.sent += 1;
      } else if (doc.kind === 'update' && r.code === 'nobody') {
        // everyone updated before the moment came: nothing to send, and not a failure
        await finish({ status: 'cancelled', error: 'Every phone had already updated, so nothing was sent.' });
      } else {
        await finish({ status: 'failed', error: r.error });
        result.failed += 1;
      }
    } catch (error) {
      console.error('[push-scheduled] send failed', error instanceof Error ? error.message : String(error));
      await finish({ status: 'failed', error: 'Something went wrong while sending.' });
      result.failed += 1;
    }
  }
  return result;
}
