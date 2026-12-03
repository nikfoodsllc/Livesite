/**
 * Pure rules for the health checks (lib/server/health/run.ts): how a check's result turns into an alert, a reminder or an
 * "it's working again" email. Kept apart from the network/database code so it can be tested on its own.
 */

export type HealthStatus = 'ok' | 'warn' | 'down';

export interface CheckResult {
  key: string;
  label: string;
  status: HealthStatus;
  /** one plain sentence for the email and the admin view */
  detail: string;
  ms?: number;
  /** set when a check was not run this time (e.g. the hourly Google check between runs) */
  skipped?: boolean;
}

export interface CheckState {
  key: string;
  label: string;
  status: HealthStatus;
  detail: string;
  /** how many runs in a row were not ok */
  failCount: number;
  /** when the current status began */
  since: Date;
  lastCheckedAt: Date;
  lastOkAt?: Date;
  /** the status the last alert email was about (cleared when it is working again) */
  alertedStatus?: HealthStatus | null;
  lastAlertAt?: Date | null;
}

/** A "down" result must repeat once (two runs, 15 minutes apart) before anyone is emailed, so a one-off blip never alerts. */
export const DOWN_RUNS_BEFORE_ALERT = 2;
/** While something stays broken, the team is reminded this often. */
export const REMINDER_MS = 12 * 3_600_000;

const rank: Record<HealthStatus, number> = { ok: 0, warn: 1, down: 2 };

export type HealthAction = 'alert' | 'reminder' | 'recovered' | null;

/** The new saved state of a check and what to email about it. */
export function nextState(prev: CheckState | null, result: CheckResult, now: Date): { state: CheckState; action: HealthAction } {
  const base = {
    key: result.key,
    label: result.label,
    status: result.status,
    detail: result.detail,
    lastCheckedAt: now,
  };
  if (result.status === 'ok') {
    const recovered = Boolean(prev?.alertedStatus);
    return {
      // alert marks are cleared explicitly (null), because the saved record is updated field by field
      state: { ...base, failCount: 0, since: prev && prev.status === 'ok' ? prev.since : now, lastOkAt: now, alertedStatus: null, lastAlertAt: null },
      action: recovered ? 'recovered' : null,
    };
  }
  const failCount = prev && prev.status !== 'ok' ? prev.failCount + 1 : 1;
  const since = prev && prev.status === result.status ? prev.since : now;
  const state: CheckState = {
    ...base,
    failCount,
    since,
    ...(prev?.lastOkAt ? { lastOkAt: prev.lastOkAt } : {}),
    ...(prev?.alertedStatus ? { alertedStatus: prev.alertedStatus } : {}),
    ...(prev?.lastAlertAt ? { lastAlertAt: prev.lastAlertAt } : {}),
  };
  const ready = result.status === 'warn' || failCount >= DOWN_RUNS_BEFORE_ALERT;
  const worse = !prev?.alertedStatus || rank[result.status] > rank[prev.alertedStatus];
  if (ready && worse) return { state: { ...state, alertedStatus: result.status, lastAlertAt: now }, action: 'alert' };
  if (prev?.alertedStatus && prev.lastAlertAt && now.getTime() - new Date(prev.lastAlertAt).getTime() >= REMINDER_MS) {
    return { state: { ...state, lastAlertAt: now }, action: 'reminder' };
  }
  return { state, action: null };
}

/** Storage use as a status: warn from 70 %, down from 85 % (Atlas stops writes when the limit is reached). */
export function storageStatus(usedMb: number, limitMb: number): HealthStatus {
  const pct = limitMb > 0 ? usedMb / limitMb : 0;
  if (pct >= 0.85) return 'down';
  if (pct >= 0.7) return 'warn';
  return 'ok';
}
