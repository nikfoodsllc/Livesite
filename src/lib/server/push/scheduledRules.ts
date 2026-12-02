/**
 * Pure rules for app notifications an admin schedules for later (Admin > Push Notification > Schedule).
 * Kept apart from the database code so they can be checked on their own.
 */

/** The earliest a send can be scheduled: a little ahead, so "now" is still Send now. */
export const MIN_LEAD_MS = 2 * 60_000;
/** The latest a send can be scheduled. */
export const MAX_AHEAD_DAYS = 60;
/** A scheduled send the site could not run within this time after its moment is not sent at all (an old "order now" would confuse people). */
export const MISSED_AFTER_MS = 2 * 3_600_000;
/** A send stuck in "sending" this long was interrupted; it is marked failed instead of being sent a second time. */
export const STUCK_AFTER_MS = 10 * 60_000;
/** How many sends can wait at once. */
export const MAX_WAITING = 50;

export type ScheduleStatus = 'scheduled' | 'sending' | 'sent' | 'failed' | 'missed' | 'cancelled';

/** Checks the chosen moment (an ISO time from the admin screen). */
export function checkSendAt(raw: unknown, now: number = Date.now()): { ok: true; sendAt: Date } | { ok: false; error: string } {
  const t = typeof raw === 'string' && raw.trim() ? Date.parse(raw) : NaN;
  if (!Number.isFinite(t)) return { ok: false, error: 'Pick a date and time' };
  if (t < now + MIN_LEAD_MS) return { ok: false, error: 'Pick a time at least 2 minutes from now (or use Send now)' };
  if (t > now + MAX_AHEAD_DAYS * 86_400_000) return { ok: false, error: `Pick a time within the next ${MAX_AHEAD_DAYS} days` };
  return { ok: true, sendAt: new Date(t) };
}

/** What the runner does with a send whose moment has come. */
export function dueAction(sendAt: Date, now: number = Date.now()): 'send' | 'missed' | 'wait' {
  const t = sendAt.getTime();
  if (t > now) return 'wait';
  return now - t > MISSED_AFTER_MS ? 'missed' : 'send';
}
