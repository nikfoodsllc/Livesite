import Stripe from 'stripe';
import { db } from '@/lib/server/db';
import { getSiteUrl, isTestSite } from '@/lib/siteUrl';
import { optimoApiKey, optimoMode } from '@/lib/server/optimoRoute/config';
import { pushMode } from '@/lib/server/push/config';
import { autocompleteAddress } from '@/lib/server/googlePlaces';
import { expiryStatus, jwtExpiry, storageStatus, type CheckResult, type HealthStatus } from './rules';

/**
 * One function per outside service the site depends on. Each answers ok / warn / down with one plain sentence, never throws,
 * and gives up after TIMEOUT_MS. Checks that cost money per call (Google) are run at most once an hour by run.ts.
 */

const TIMEOUT_MS = 12_000;
type Env = Record<string, string | undefined>;

const ok = (key: string, label: string, detail: string): CheckResult => ({ key, label, status: 'ok', detail });
const bad = (key: string, label: string, status: HealthStatus, detail: string): CheckResult => ({ key, label, status, detail });

async function timed(key: string, label: string, fn: () => Promise<CheckResult>): Promise<CheckResult> {
  const started = Date.now();
  try {
    const result = await Promise.race([
      fn(),
      new Promise<CheckResult>((resolve) => setTimeout(() => resolve(bad(key, label, 'down', `No answer within ${TIMEOUT_MS / 1000} seconds.`)), TIMEOUT_MS)),
    ]);
    return { ...result, ms: Date.now() - started };
  } catch (error) {
    return { ...bad(key, label, 'down', `Failed: ${short(error)}`), ms: Date.now() - started };
  }
}

const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 200);
const mb = (bytes: number) => Math.round((bytes / 1048576) * 10) / 10;

/** MongoDB: reachable, and how full the cluster's storage is (data + indexes of every database, as Atlas counts it). */
export function checkMongo(env: Env = process.env): Promise<CheckResult> {
  const key = 'mongodb', label = 'Database (MongoDB)';
  return timed(key, label, async () => {
    const col = await db.getCollectionForOperations('orders');
    const database = col.db as unknown as import('mongodb').Db;
    await database.command({ ping: 1 });
    const limitMb = Number(env.MONGODB_STORAGE_LIMIT_MB) > 0 ? Number(env.MONGODB_STORAGE_LIMIT_MB) : 512;
    let usedBytes = 0;
    let scope = 'this database';
    try {
      const list = await database.admin().listDatabases({ nameOnly: true });
      const names = list.databases.map((d) => d.name).filter((n) => !['admin', 'local', 'config'].includes(n));
      for (const name of names) {
        const s = await database.client.db(name).command({ dbStats: 1 });
        usedBytes += Number(s.dataSize ?? 0) + Number(s.indexSize ?? 0);
      }
      scope = `${names.length} databases`;
    } catch {
      const s = await database.command({ dbStats: 1 });
      usedBytes = Number(s.dataSize ?? 0) + Number(s.indexSize ?? 0);
    }
    const usedMb = mb(usedBytes);
    const pct = Math.round((usedMb / limitMb) * 100);
    const status = storageStatus(usedMb, limitMb);
    const detail = `Storage ${usedMb} MB of ${limitMb} MB used (${pct}%, ${scope}).`;
    if (status === 'ok') return ok(key, label, detail);
    return bad(key, label, status, `${detail} When it is full, Atlas stops new orders and sign-ups from being saved: upgrade the cluster or clear old data.`);
  });
}

/** Google address search (Add Address on the website, app and admin). Costs a fraction of a cent per run, so run.ts runs it hourly. */
export function checkGooglePlaces(env: Env = process.env): Promise<CheckResult> {
  const key = 'google_places', label = 'Google address search';
  return timed(key, label, async () => {
    const apiKey = env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return bad(key, label, 'down', 'GOOGLE_MAPS_API_KEY is not set, so customers cannot search for an address.');
    try {
      const found = await autocompleteAddress('400 Broad St Seattle', apiKey);
      if (found.length === 0) return bad(key, label, 'down', 'Google answered but found no address for a known Seattle address.');
      return ok(key, label, `Working (${found.length} suggestions for a test address).`);
    } catch (error) {
      return bad(key, label, 'down', `Google refuses address searches: ${short(error)}. Customers see "No addresses found" when adding an address.`);
    }
  });
}

/** Stripe: the secret key works and is the right mode for this site (live on the real site, test on the test site). */
export function checkStripe(env: Env = process.env): Promise<CheckResult> {
  const key = 'stripe', label = 'Payments (Stripe)';
  return timed(key, label, async () => {
    const secret = env.STRIPE_SECRET_KEY;
    if (!secret) return bad(key, label, 'down', 'STRIPE_SECRET_KEY is not set: nobody can pay.');
    const stripe = new Stripe(secret, { apiVersion: '2025-10-29.clover' });
    const balance = await stripe.balance.retrieve();
    const wantLive = !isTestSite(env);
    if (balance.livemode !== wantLive) {
      return bad(key, label, 'down', `The Stripe key is a ${balance.livemode ? 'LIVE' : 'TEST'} key, but this site needs a ${wantLive ? 'live' : 'test'} key.`);
    }
    if (!env.STRIPE_WEBHOOK_SECRET) return bad(key, label, 'down', 'STRIPE_WEBHOOK_SECRET is not set: paid orders will not be confirmed.');
    return ok(key, label, `Working (${balance.livemode ? 'live' : 'test'} mode).`);
  });
}

/**
 * Email (Resend). The site's key may only send, so asking Resend for its domains answers "restricted_api_key" when the key
 * is valid and "API key is invalid" when it is not; no email is sent. Also looks at the order emails of the last 3 hours.
 */
export function checkEmail(env: Env = process.env): Promise<CheckResult> {
  const key = 'email', label = 'Email (Resend)';
  return timed(key, label, async () => {
    if (env.EMAIL_PROVIDER === 'mailtrap') return ok(key, label, 'Using Mailtrap (test inbox).');
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) return bad(key, label, 'down', 'RESEND_API_KEY is not set: no emails go out.');
    const res = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${apiKey}` }, cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as { name?: string; message?: string };
    const keyValid = res.ok || body.name === 'restricted_api_key';
    if (!keyValid) return bad(key, label, 'down', `Resend refuses the key (${res.status} ${body.name ?? ''} ${body.message ?? ''}). Order confirmations and password resets are not sent.`.replace(/\s+/g, ' '));
    const since = new Date(Date.now() - 3 * 3_600_000);
    const orders = await db.getCollectionForOperations('orders');
    const [failed, sent] = await Promise.all([
      orders.countDocuments({ 'emailStatus.status': 'failed', 'emailStatus.lastAttempt': { $gte: since } } as never),
      orders.countDocuments({ 'emailStatus.status': 'sent', 'emailStatus.lastAttempt': { $gte: since } } as never),
    ]);
    if (failed >= 3 && sent === 0) return bad(key, label, 'down', `The last ${failed} order confirmation emails (3 hours) all failed to send.`);
    if (failed >= 3) return bad(key, label, 'warn', `${failed} order confirmation emails failed in the last 3 hours (${sent} were sent).`);
    return ok(key, label, `Working (${sent} order emails sent in the last 3 hours${failed ? `, ${failed} failed` : ''}).`);
  });
}

/** OptimoRoute: answers, and no stops stuck as failed (only while the sync is switched on). */
export function checkOptimoRoute(env: Env = process.env): Promise<CheckResult> {
  const key = 'optimoroute', label = 'Delivery routes (OptimoRoute)';
  return timed(key, label, async () => {
    if (optimoMode(env) === 'off') return ok(key, label, 'Switched off on this site.');
    const apiKey = optimoApiKey(env);
    if (!apiKey) return bad(key, label, 'down', 'OPTIMOROUTE_API_KEY is not set while the sync is on.');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    const res = await fetch(`https://api.optimoroute.com/v1/get_routes?key=${encodeURIComponent(apiKey)}&date=${today}`, { cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as { success?: boolean; code?: string; message?: string };
    if (!res.ok || body.success === false) return bad(key, label, 'down', `OptimoRoute refuses requests (${res.status} ${body.code ?? ''} ${body.message ?? ''}). New orders are not added to the routes.`.replace(/\s+/g, ' '));
    const stops = await db.getCollectionForOperations('optimoStops');
    const failed = await stops.countDocuments({ state: { $in: ['failed', 'remove_failed'] }, updatedAt: { $gte: new Date(Date.now() - 2 * 86_400_000) } } as never);
    if (failed > 0) return bad(key, label, 'warn', `${failed} delivery stop(s) from the last 2 days could not be added to or removed from OptimoRoute (see Orders > OptimoRoute filter: Failed).`);
    return ok(key, label, 'Working.');
  });
}

/** App notifications (Expo push service), only while PUSH is on or dry. */
export function checkPush(env: Env = process.env): Promise<CheckResult> {
  const key = 'push', label = 'App notifications (Expo)';
  return timed(key, label, async () => {
    if (pushMode(env) === 'off') return ok(key, label, 'Switched off on this site.');
    const res = await fetch('https://exp.host/--/api/v2/push/getReceipts', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ids: [] }), cache: 'no-store' });
    if (!res.ok) return bad(key, label, 'down', `Expo's notification service answers ${res.status}: app notifications may not arrive.`);
    return ok(key, label, 'Working.');
  });
}

/** Cloudinary (food and banner pictures): answers, and the plan's monthly credits are not used up. */
export function checkCloudinary(env: Env = process.env): Promise<CheckResult> {
  const key = 'cloudinary', label = 'Pictures (Cloudinary)';
  return timed(key, label, async () => {
    const cloud = env.CLOUDINARY_CLOUD_NAME, k = env.CLOUDINARY_API_KEY, s = env.CLOUDINARY_API_SECRET;
    if (!cloud || !k || !s) return ok(key, label, 'Not set up on this site.');
    const auth = `Basic ${Buffer.from(`${k}:${s}`).toString('base64')}`;
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/usage`, { headers: { Authorization: auth }, cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as { credits?: { used_percent?: number }; error?: { message?: string } };
    if (!res.ok) return bad(key, label, 'down', `Cloudinary refuses the key (${res.status} ${body.error?.message ?? ''}). New pictures cannot be uploaded.`.trim());
    const pct = Number(body.credits?.used_percent ?? 0);
    if (pct >= 95) return bad(key, label, 'down', `Cloudinary has used ${pct.toFixed(0)}% of this month's credits: pictures may stop loading on the site.`);
    if (pct >= 80) return bad(key, label, 'warn', `Cloudinary has used ${pct.toFixed(0)}% of this month's credits.`);
    return ok(key, label, `Working (${pct.toFixed(0)}% of monthly credits used).`);
  });
}

/** Sign in with Apple: its secret is a token that Apple lets live at most 6 months; warns before it runs out. */
export function checkAppleSignIn(env: Env = process.env, now = new Date()): Promise<CheckResult> {
  const key = 'apple_signin', label = 'Sign in with Apple';
  return timed(key, label, async () => {
    if (!env.APPLE_CLIENT_ID) return ok(key, label, 'Not set up on this site.');
    const exp = jwtExpiry(env.APPLE_CLIENT_SECRET);
    if (!exp) return bad(key, label, 'warn', 'APPLE_CLIENT_SECRET is missing or not readable, so its expiry date cannot be checked.');
    const status = expiryStatus(exp, now);
    const day = exp.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' });
    if (status === 'ok') return ok(key, label, `Secret valid until ${day}.`);
    return bad(key, label, status, `The Sign in with Apple secret ${exp < now ? 'expired' : 'expires'} on ${day}. Make a new one (Apple Developer > Keys) and update APPLE_CLIENT_SECRET, or Apple sign-in stops working.`);
  });
}

/** The site's own menu and the admin panel answer from outside. */
export function checkWebsites(env: Env = process.env): Promise<CheckResult> {
  const key = 'websites', label = 'Website menu and admin panel';
  return timed(key, label, async () => {
    const site = getSiteUrl(env).replace(/\/+$/, '');
    const admin = (env.ADMIN_URL || (isTestSite(env) ? 'https://nikfoodsadmin-dev.vercel.app' : 'https://nikfoodsadmin.vercel.app')).replace(/\/+$/, '');
    const [menu, adminPage] = await Promise.all([
      fetch(`${site}/api/home-menu`, { cache: 'no-store' }).then((r) => r.status).catch(() => 0),
      fetch(`${admin}/login`, { cache: 'no-store' }).then((r) => r.status).catch(() => 0),
    ]);
    const problems = [menu !== 200 ? `the menu (${site}/api/home-menu) answers ${menu || 'nothing'}` : '', adminPage !== 200 ? `the admin panel answers ${adminPage || 'nothing'}` : ''].filter(Boolean);
    if (problems.length) return bad(key, label, 'down', `${problems.join(' and ')}.`.replace(/^./, (c) => c.toUpperCase()));
    return ok(key, label, 'Both answer.');
  });
}

export const HOURLY_CHECKS = new Set(['google_places', 'cloudinary']);

export const ALL_CHECKS: Array<{ key: string; run: (env?: Env) => Promise<CheckResult> }> = [
  { key: 'mongodb', run: checkMongo },
  { key: 'stripe', run: checkStripe },
  { key: 'email', run: checkEmail },
  { key: 'google_places', run: checkGooglePlaces },
  { key: 'optimoroute', run: checkOptimoRoute },
  { key: 'push', run: checkPush },
  { key: 'cloudinary', run: checkCloudinary },
  { key: 'apple_signin', run: (env) => checkAppleSignIn(env) },
  { key: 'websites', run: checkWebsites },
];
