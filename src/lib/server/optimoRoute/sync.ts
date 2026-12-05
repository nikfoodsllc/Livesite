import { db } from '@/lib/server/db';
import { checkStockAlertsSafe } from '@/lib/server/stockAlerts';
import { alertStopProblems } from './stopAlerts';
import type { Order } from '@/types/order';
import { optimoMode } from './config';
import { createStop, deleteStop, geocodeAddress, searchOrdersForDate, setStopPin, updateStopDetails } from './client';
import { hasCoordinates, judgePin, pinNeedsMove, type Pin } from './pinRules';
import { ROUTE_ORDER_PAYMENT_CLAUSES, buildOptimoOrder, deliveryDaysOf, findExistingStop, isRouteOrder, stopDetailsOf, stopKeyFor, type ExistingOptimoOrder } from './stops';

/**
 * Keeps OptimoRoute in step with confirmed orders.
 *
 * - A stop is sent when an order is paid (the Stripe webhook, an admin cash order, "paid another way") and by the
 *   30-minute reconcile job for anything that was missed.
 * - Our own record of every stop is the `optimoStops` collection (one document per customer per day, with the orders
 *   behind it), so two events for one payment, or two orders for one customer and day, never create a second stop.
 * - Before creating, OptimoRoute is asked what it already has for that day: a stop with the same phone and street (for
 *   example Kunal's own upload) is adopted instead of duplicated.
 * - A stop whose orders are all cancelled / fully refunded is removed (when OptimoRoute allows it; otherwise it is
 *   flagged `remove_failed` so it is visible).
 * Nothing here ever throws into a payment: callers use syncOrderSafely.
 */

const LOCK_STALE_MS = 2 * 60 * 1000;
const STOPS = 'optimoStops';

export type StopState = 'new' | 'creating' | 'sent' | 'adopted' | 'failed' | 'removed' | 'remove_failed';

export interface StopDoc {
  stopKey: string;
  date: string;
  orderIds: string[];
  state: StopState;
  optimoId?: string;
  optimoOrderNo?: string;
  attempts?: number;
  lastError?: string;
  /** The address text and coordinates this stop had in OptimoRoute when we last looked (see pinRules.ts) */
  pin?: Pin;
  pinFixedAt?: Date;
  /** Set when OptimoRoute accepted the stop: it only counts as 'in OptimoRoute' once a read-back shows it (verifiedAt). */
  verifyNeeded?: boolean;
  verifiedAt?: Date;
  lock?: { at: Date };
  createdAt?: Date;
  updatedAt?: Date;
}

export interface StopOutcome {
  date: string;
  stopKey: string;
  result: 'sent' | 'pending' | 'adopted' | 'already' | 'in_progress' | 'failed' | 'would_create' | 'would_adopt' | 'past' | 'removed' | 'remove_failed' | 'kept' | 'would_remove' | 'updated' | 'would_update';
  orderNo?: string;
  error?: string;
}

/** Today in Pacific time as YYYY-MM-DD (the delivery days are Pacific days). */
export function pacificToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

let indexReady = false;
async function stopsCollection() {
  const collection = await db.getCollectionForOperations<StopDoc>(STOPS);
  if (!indexReady) {
    await collection.createIndex({ stopKey: 1 }, { unique: true }).catch(() => undefined);
    await collection.createIndex({ date: 1, state: 1 }).catch(() => undefined);
    indexReady = true;
  }
  return collection;
}

const trim = (text: string | undefined) => (text ?? '').slice(0, 300);

/** Looks up OptimoRoute's orders for a day once per run. */
function dayLookup() {
  const cache = new Map<string, Promise<{ ok: boolean; list: ExistingOptimoOrder[]; error?: string }>>();
  return (date: string) => {
    let entry = cache.get(date);
    if (!entry) {
      entry = searchOrdersForDate(date).then((r) => ({ ok: r.ok, list: r.data ?? [], error: r.ok ? undefined : `${r.code ?? ''} ${r.message ?? ''}`.trim() }));
      cache.set(date, entry);
    }
    return entry;
  };
}

/** Sends (or in dry mode only reports) the stops of one order. */
export async function syncOrder(orderId: string, options: { now?: Date; lookup?: ReturnType<typeof dayLookup> } = {}): Promise<{ mode: string; outcomes: StopOutcome[] }> {
  const mode = optimoMode();
  if (mode === 'off') return { mode, outcomes: [] };
  const now = options.now ?? new Date();
  const found = await db.readOne<Order>('orders', { orderId } as never);
  const order = found.success ? found.data : null;
  if (!order) return { mode, outcomes: [] };
  if (!isRouteOrder(order)) return mode === 'on' ? releaseOrder(orderId, { now }) : { mode, outcomes: [] };

  const lookup = options.lookup ?? dayLookup();
  const today = pacificToday(now);
  const outcomes: StopOutcome[] = [];

  for (const day of deliveryDaysOf(order)) {
    const stopKey = stopKeyFor(order, day.date);
    if (day.date < today) {
      outcomes.push({ date: day.date, stopKey, result: 'past' });
      continue;
    }
    const payload = buildOptimoOrder(order, day.date);

    if (mode === 'dry') {
      const existing = await lookup(day.date);
      const match = existing.ok ? findExistingStop(existing.list, order) : undefined;
      outcomes.push({ date: day.date, stopKey, result: match ? 'would_adopt' : 'would_create', orderNo: payload.orderNo, error: existing.ok ? undefined : existing.error });
      continue;
    }

    const stops = await stopsCollection();
    const doc = await stops.findOneAndUpdate(
      { stopKey },
      { $addToSet: { orderIds: orderId }, $setOnInsert: { stopKey, date: day.date, state: 'new', attempts: 0, createdAt: now }, $set: { updatedAt: now } },
      { upsert: true, returnDocument: 'after' }
    );
    if (doc && (doc.state === 'sent' || doc.state === 'adopted')) {
      // a stop OptimoRoute accepted but that has not shown up there yet is still pending for this order too
      outcomes.push({ date: day.date, stopKey, result: doc.verifyNeeded && !doc.verifiedAt ? 'pending' : 'already', orderNo: doc.optimoOrderNo });
      continue;
    }
    const claimed = await stops.findOneAndUpdate(
      { stopKey, $or: [{ state: { $in: ['new', 'failed', 'removed'] } }, { state: 'creating', 'lock.at': { $lt: new Date(now.getTime() - LOCK_STALE_MS) } }] },
      { $set: { state: 'creating', lock: { at: now }, updatedAt: now } },
      { returnDocument: 'after' }
    );
    if (!claimed) {
      outcomes.push({ date: day.date, stopKey, result: 'in_progress' });
      continue;
    }

    const existing = await lookup(day.date);
    if (!existing.ok) {
      // cannot tell whether OptimoRoute already has it: do not risk a duplicate, try again later
      await stops.updateOne({ stopKey }, { $set: { state: 'failed', lastError: trim(existing.error), updatedAt: new Date() }, $inc: { attempts: 1 }, $unset: { lock: '' } });
      outcomes.push({ date: day.date, stopKey, result: 'failed', error: trim(existing.error) });
      continue;
    }
    const match = findExistingStop(existing.list, order);
    if (match) {
      await stops.updateOne({ stopKey }, { $set: { state: 'adopted', optimoId: match.id, optimoOrderNo: match.orderNo ?? '', updatedAt: new Date() }, $unset: { lock: '', lastError: '' } });
      outcomes.push({ date: day.date, stopKey, result: 'adopted', orderNo: match.orderNo });
      continue;
    }
    const created = await createStop(payload);
    if (created.ok || created.code === 'ERR_ORD_EXISTS') {
      // OptimoRoute said yes: only call it sent once a fresh read-back shows the stop there (otherwise it is checked again every few minutes)
      let visible = !created.ok;
      if (created.ok) {
        const back = await searchOrdersForDate(day.date);
        visible = back.ok && (back.data ?? []).some((o) => o.orderNo === payload.orderNo || (created.data?.id && o.id === created.data.id));
      }
      const when = new Date();
      await stops.updateOne({ stopKey }, { $set: { state: created.ok ? 'sent' : 'adopted', optimoId: created.data?.id, optimoOrderNo: payload.orderNo, updatedAt: when, ...(created.ok ? { verifyNeeded: true, ...(visible ? { verifiedAt: when } : {}) } : {}) }, $unset: { lock: '', lastError: '' } });
      outcomes.push({ date: day.date, stopKey, result: created.ok ? (visible ? 'sent' : 'pending') : 'adopted', orderNo: payload.orderNo });
    } else {
      const error = trim(`${created.code ?? ''} ${created.message ?? ''}`.trim());
      await stops.updateOne({ stopKey }, { $set: { state: 'failed', lastError: error, updatedAt: new Date() }, $inc: { attempts: 1 }, $unset: { lock: '' } });
      outcomes.push({ date: day.date, stopKey, result: 'failed', error, orderNo: payload.orderNo });
    }
  }

  if (mode === 'on' && outcomes.length > 0) await recordOnOrder(orderId, outcomes, now);
  return { mode, outcomes };
}

/** A short summary on the order itself, so the admin can see where it stands. */
async function recordOnOrder(orderId: string, outcomes: StopOutcome[], now: Date) {
  const relevant = outcomes.filter((o) => o.result !== 'past');
  if (relevant.length === 0) return;
  const failed = relevant.some((o) => o.result === 'failed' || o.result === 'remove_failed');
  // 'pending' = OptimoRoute accepted it (or another order is still making the shared stop) but it is not showing there yet
  const pending = relevant.some((o) => o.result === 'pending' || o.result === 'in_progress');
  const state = failed ? 'failed' : relevant.every((o) => o.result === 'removed') ? 'removed' : pending ? 'pending' : 'sent';
  await db.updateOne(
    'orders',
    { orderId } as never,
    { $set: { optimo: { state, at: now, stops: relevant.map((o) => ({ date: o.date, result: o.result, orderNo: o.orderNo, error: o.error })) } } } as never
  );
}

/** Takes an order (cancelled, refunded) off its stops; a stop with no live order left is removed from OptimoRoute. */
export async function releaseOrder(orderId: string, options: { now?: Date; onlyDates?: string[]; includePast?: boolean } = {}): Promise<{ mode: string; outcomes: StopOutcome[] }> {
  const mode = optimoMode();
  if (mode === 'off') return { mode, outcomes: [] };
  const now = options.now ?? new Date();
  const today = pacificToday(now);
  const stops = await stopsCollection();
  // onlyDates: take the order off just those days (a delivery date moved), not off every stop it has
  // includePast: also stops of days that have gone by (an order deleted for good, even after it was delivered)
  const dateFilter = options.onlyDates ? (options.includePast ? { $in: options.onlyDates } : { $gte: today, $in: options.onlyDates }) : options.includePast ? { $exists: true } : { $gte: today };
  const docs = await stops.find({ orderIds: orderId, date: dateFilter, state: { $in: ['sent', 'adopted', 'failed', 'new', 'remove_failed'] } }).toArray();
  const outcomes: StopOutcome[] = [];
  for (const doc of docs) {
    const others = doc.orderIds.filter((id) => id !== orderId);
    let live = 0;
    if (others.length > 0) {
      const read = await db.read<Order>('orders', { orderId: { $in: others } } as never);
      live = (read.success ? read.data ?? [] : []).filter((o: Order) => isRouteOrder(o)).length;
    }
    if (live > 0) {
      if (mode === 'on') await stops.updateOne({ stopKey: doc.stopKey }, { $pull: { orderIds: orderId }, $set: { updatedAt: now } });
      outcomes.push({ date: doc.date, stopKey: doc.stopKey, result: 'kept' });
      continue;
    }
    if (mode === 'dry') {
      outcomes.push({ date: doc.date, stopKey: doc.stopKey, result: 'would_remove', orderNo: doc.optimoOrderNo });
      continue;
    }
    if (doc.state === 'failed' || doc.state === 'new') {
      await stops.updateOne({ stopKey: doc.stopKey }, { $set: { state: 'removed', updatedAt: now }, $pull: { orderIds: orderId } });
      outcomes.push({ date: doc.date, stopKey: doc.stopKey, result: 'removed' });
      continue;
    }
    const removed = await deleteStop({ id: doc.optimoId, orderNo: doc.optimoOrderNo || undefined });
    if (removed.ok || removed.code === 'ERR_ORD_NOT_FOUND') {
      await stops.updateOne({ stopKey: doc.stopKey }, { $set: { state: 'removed', updatedAt: now }, $pull: { orderIds: orderId }, $unset: { lastError: '' } });
      outcomes.push({ date: doc.date, stopKey: doc.stopKey, result: 'removed' });
    } else {
      const error = trim(`${removed.code ?? ''} ${removed.message ?? ''}`.trim());
      await stops.updateOne({ stopKey: doc.stopKey }, { $set: { state: 'remove_failed', lastError: error, updatedAt: now } });
      outcomes.push({ date: doc.date, stopKey: doc.stopKey, result: 'remove_failed', error });
    }
  }
  if (mode === 'on' && outcomes.length > 0) await recordOnOrder(orderId, outcomes, now);
  return { mode, outcomes };
}

/**
 * An order's delivery date was moved: take it off the stops of the dates it left (a stop with no other live order
 * is removed from OptimoRoute), then send the stops of its current dates. The removal goes first so the order's
 * summary ends on the result of the new stops.
 */
export async function moveOrderStops(orderId: string, leftDates: string[], options: { now?: Date } = {}): Promise<{ mode: string; removed: StopOutcome[]; added: StopOutcome[] }> {
  const mode = optimoMode();
  if (mode === 'off') return { mode, removed: [], added: [] };
  const now = options.now ?? new Date();
  const removed = leftDates.length > 0 ? (await releaseOrder(orderId, { now, onlyDates: leftDates })).outcomes : [];
  const added = (await syncOrder(orderId, { now })).outcomes;
  return { mode, removed, added };
}

/**
 * An order's delivery address changed. Each upcoming stop of the order is changed IN PLACE in OptimoRoute (same stop, so a route it
 * is already on is kept) and its record gets the new key. When that is not possible the order is taken off the old stop and a new
 * stop is made: the stop is shared with another live order of the customer, a stop for the new address already exists that day,
 * or OptimoRoute refused the update. Never throws; a stop that could not be fixed shows as failed and the 30-minute check tries again.
 */
export async function updateOrderStopsAddress(orderId: string, options: { now?: Date } = {}): Promise<{ mode: string; outcomes: StopOutcome[] }> {
  const mode = optimoMode();
  if (mode === 'off') return { mode, outcomes: [] };
  const now = options.now ?? new Date();
  const found = await db.readOne<Order>('orders', { orderId } as never);
  const order = found.success ? found.data : null;
  if (!order || !isRouteOrder(order)) return { mode, outcomes: [] };
  const today = pacificToday(now);
  const current = new Set(deliveryDaysOf(order).map((d) => d.date));
  const stops = await stopsCollection();
  const docs = await stops.find({ orderIds: orderId, date: { $gte: today }, state: { $in: ['sent', 'adopted'] } }).toArray();
  const outcomes: StopOutcome[] = [];
  const recreate: string[] = [];
  // OptimoRoute does not re-place a stop when only its address text changes, so the new address is geocoded here once
  const details = stopDetailsOf(order);
  let spot: { lat: number; lng: number } | null | undefined;

  for (const doc of docs) {
    if (!current.has(doc.date)) continue; // a moved date is handled by the date change
    const newKey = stopKeyFor(order, doc.date);
    if (doc.stopKey === newKey) continue; // the address on the stop is already the order's
    let sharedLive = 0;
    const others = doc.orderIds.filter((id) => id !== orderId);
    if (others.length > 0) {
      const read = await db.read<Order>('orders', { orderId: { $in: others } } as never);
      sharedLive = (read.success ? read.data ?? [] : []).filter((o: Order) => isRouteOrder(o)).length;
    }
    const taken = await stops.findOne({ stopKey: newKey, state: { $in: ['sent', 'adopted', 'creating', 'new'] } });
    if (sharedLive > 0 || taken) {
      recreate.push(doc.date);
      continue;
    }
    if (mode === 'dry') {
      outcomes.push({ date: doc.date, stopKey: newKey, result: 'would_update', orderNo: doc.optimoOrderNo });
      continue;
    }
    if (spot === undefined) spot = await geocodeAddress(details.address);
    if (!spot) {
      recreate.push(doc.date); // the new address cannot be placed on the map: a new stop is flagged by OptimoRoute instead of keeping the old pin
      continue;
    }
    const updated = await updateStopDetails({ id: doc.optimoId, orderNo: doc.optimoOrderNo || undefined }, details, spot);
    if (updated.ok) {
      await stops.updateOne({ stopKey: doc.stopKey }, { $set: { stopKey: newKey, pin: { address: details.address, lat: spot.lat, lng: spot.lng }, updatedAt: now }, $unset: { lastError: '' } });
      outcomes.push({ date: doc.date, stopKey: newKey, result: 'updated', orderNo: doc.optimoOrderNo });
    } else {
      recreate.push(doc.date); // could not change it: try taking it off and making a new stop
    }
  }

  if (recreate.length > 0) {
    const removed = (await releaseOrder(orderId, { now, onlyDates: recreate })).outcomes;
    outcomes.push(...removed.filter((o) => o.result === 'remove_failed' || o.result === 'would_remove'));
  }
  // stops for the new address that are still missing (after a take-off, or an earlier failure)
  const added = (await syncOrder(orderId, { now })).outcomes;
  const seen = new Set(outcomes.map((o) => o.date + o.result));
  for (const o of added) if (o.result !== 'already' && o.result !== 'past' && !seen.has(o.date + o.result)) outcomes.push(o);
  if (mode === 'on' && outcomes.length > 0) await recordOnOrder(orderId, outcomes.map((o) => (o.result === 'updated' ? { ...o, result: 'sent' as const } : o)), now);
  return { mode, outcomes };
}

/** For payment handlers: never throws, and gives up waiting after a few seconds (the reconcile job finishes the rest). */
export async function syncOrderSafely(orderId: string, waitMs = 9000): Promise<void> {
  // every place that calls this is a moment an order started to count, so the team's low-stock emails are checked here too
  await checkStockAlertsSafe(orderId);
  if (optimoMode() === 'off') return;
  try {
    await Promise.race([
      syncOrder(orderId).then(() => alertStopProblems()),
      new Promise((resolve) => setTimeout(resolve, waitMs)),
    ]);
  } catch (error) {
    console.error('[optimoroute] sync failed', { orderId, message: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Store credit was just given for items of an order: those items are not delivered, so the order leaves the route entirely when
 * nothing is left, or leaves the stops of the days that have nothing left. `datesBefore` are the delivery days it had before the
 * credit. Never throws; the reconcile job finishes anything this misses.
 */
export async function syncAfterCredit(orderId: string, datesBefore: string[], waitMs = 9000): Promise<void> {
  if (optimoMode() === 'off') return;
  try {
    const work = (async () => {
      const found = await db.readOne<Order>('orders', { orderId } as never);
      const order = found.success ? found.data : null;
      if (!order) return;
      if (!isRouteOrder(order)) {
        await releaseOrder(orderId);
        return;
      }
      const now = new Set(deliveryDaysOf(order).map((d) => d.date));
      const left = datesBefore.filter((d) => !now.has(d));
      if (left.length > 0) await releaseOrder(orderId, { onlyDates: left });
    })();
    await Promise.race([work, new Promise((resolve) => setTimeout(resolve, waitMs))]);
  } catch (error) {
    console.error('[optimoroute] could not update the route after a credit', { orderId, message: error instanceof Error ? error.message : String(error) });
  }
}

export interface ReconcileSummary {
  mode: string;
  ordersChecked: number;
  sent: number;
  adopted: number;
  failed: number;
  removed: number;
  removeFailed: number;
  stoppedEarly: boolean;
  /** Orders whose OptimoRoute summary was brought up to date (a shared stop that had been left as in progress) */
  summariesRefreshed?: number;
  /** Upcoming stops whose pin was still on the old address and was moved */
  pinsFixed?: number;
}

/**
 * The safety net, run every 30 minutes: sends any paid order whose upcoming stops are missing or failed, and removes
 * stops whose orders have since been cancelled or fully refunded (also done by an admin in the admin panel, which does
 * not call this site).
 */
export async function reconcile(options: { now?: Date; budgetMs?: number } = {}): Promise<ReconcileSummary> {
  const mode = optimoMode();
  const summary: ReconcileSummary = { mode, ordersChecked: 0, sent: 0, adopted: 0, failed: 0, removed: 0, removeFailed: 0, stoppedEarly: false };
  if (mode === 'off') return summary;
  const now = options.now ?? new Date();
  const started = Date.now();
  const budget = options.budgetMs ?? 45000;
  const today = pacificToday(now);
  const lookup = dayLookup();
  const stops = await stopsCollection();

  const tally = (outcomes: StopOutcome[]) => {
    for (const o of outcomes) {
      if (o.result === 'sent') summary.sent++;
      else if (o.result === 'adopted') summary.adopted++;
      else if (o.result === 'failed') summary.failed++;
      else if (o.result === 'removed') summary.removed++;
      else if (o.result === 'remove_failed') summary.removeFailed++;
    }
  };

  // 1. paid orders with an upcoming delivery day whose stop is not sent yet
  const read = await db.read<Order>('orders', {
    status: { $ne: 'cancelled' },
    // an order marked Delivered by hand is finished: step 2 takes its stops off the route
    $nor: [{ status: 'delivered', deliveredBy: { $ne: 'optimoroute' } }],
    // catering orders never go on the route
    cateringRequestId: { $exists: false },
    $and: [{ $or: ROUTE_ORDER_PAYMENT_CLAUSES }, { $or: [{ 'items.deliveryDate': { $gte: today } }, { 'items.actualDeliveryDate': { $gte: today } }] }],
  } as never, { limit: 500 } as never);
  const orders = (read.success ? read.data ?? [] : []) as Order[];
  const wanted = orders.map((o) => ({ order: o, keys: deliveryDaysOf(o).filter((d) => d.date >= today).map((d) => stopKeyFor(o, d.date)) })).filter((x) => x.keys.length > 0);
  const known = await stops.find({ stopKey: { $in: wanted.flatMap((x) => x.keys) } }).toArray();
  const done = new Set(known.filter((k) => k.state === 'sent' || k.state === 'adopted').map((k) => k.stopKey));
  for (const { order, keys } of wanted) {
    if (keys.every((k) => done.has(k))) continue;
    if (Date.now() - started > budget) {
      summary.stoppedEarly = true;
      break;
    }
    summary.ordersChecked++;
    tally((await syncOrder(order.orderId, { now, lookup })).outcomes);
  }

  // 2. stops whose orders were cancelled or fully refunded
  const live = await stops.find({ date: { $gte: today }, state: { $in: ['sent', 'adopted', 'remove_failed'] } }).toArray();
  const ids = [...new Set(live.flatMap((s) => s.orderIds))];
  if (ids.length > 0) {
    const all = await db.read<Order>('orders', { orderId: { $in: ids } } as never, { limit: 1000 } as never);
    const orderList = (all.success ? all.data ?? [] : []) as Order[];
    const eligible = new Set(orderList.filter((o) => isRouteOrder(o)).map((o) => o.orderId));
    const gone = ids.filter((id) => !eligible.has(id));
    for (const orderId of gone) {
      if (Date.now() - started > budget) {
        summary.stoppedEarly = true;
        break;
      }
      tally((await releaseOrder(orderId, { now })).outcomes);
    }

    // 3. stops on a date the order no longer has (an admin moved its delivery date and the removal did not go through)
    for (const order of orderList) {
      if (!isRouteOrder(order)) continue;
      const current = deliveryDaysOf(order).map((d) => d.date);
      if (current.length === 0) continue;
      const left = [...new Set(live.filter((s) => s.orderIds.includes(order.orderId) && !current.includes(s.date)).map((s) => s.date))];
      if (left.length === 0) continue;
      if (Date.now() - started > budget) {
        summary.stoppedEarly = true;
        break;
      }
      tally((await releaseOrder(order.orderId, { now, onlyDates: left })).outcomes);
    }
    // 3b. a stop still shows the old address (an admin changed the order's address and the update did not go through)
    for (const order of orderList) {
      if (!isRouteOrder(order)) continue;
      const current = new Set(deliveryDaysOf(order).map((d) => d.date));
      const stale = live.some((s) => s.state !== 'remove_failed' && s.orderIds.includes(order.orderId) && current.has(s.date) && s.stopKey !== stopKeyFor(order, s.date));
      if (!stale) continue;
      if (Date.now() - started > budget) {
        summary.stoppedEarly = true;
        break;
      }
      tally((await updateOrderStopsAddress(order.orderId, { now })).outcomes);
    }
    // 3c. a stop whose address text was changed but whose pin was not (see pinRules.ts)
    if (mode === 'on') summary.pinsFixed = await checkPins(live, lookup, { now, started, budget, today });
  }
  // 3d. stops OptimoRoute accepted: confirm they show there (the 5-minute job does this too)
  try {
    await verifyPendingStops({ now });
  } catch (error) {
    console.error('[optimoroute] verify failed', error instanceof Error ? error.message : String(error));
  }
  // 4. summaries on orders that still say a shared stop is in progress
  try {
    summary.summariesRefreshed = (await refreshStaleSummaries()).fixed;
  } catch (error) {
    console.error('[optimoroute] summary refresh failed', error instanceof Error ? error.message : String(error));
  }
  // 5. support hears about stops that could not be created (and about the ones that were fixed)
  await alertStopProblems({ now });
  return summary;
}

/** How many days ahead the pin check looks (the days that are, or are about to be, planned). */
const PIN_CHECK_DAYS = 3;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Compares what OptimoRoute shows for each upcoming stop with what we last saw. If its address text changed but its
 * coordinates did not (an update that changed the text only: our own older sync, or someone typing a new address in
 * OptimoRoute's Edit location box), the address is geocoded and the pin moved there. A first look only records the pin.
 * Never throws; a problem is logged and tried again at the next run.
 */
export async function checkPins(
  live: StopDoc[],
  lookup: ReturnType<typeof dayLookup>,
  run: { now: Date; started: number; budget: number; today: string }
): Promise<number> {
  const stops = await stopsCollection();
  const lastDay = addDays(run.today, PIN_CHECK_DAYS);
  const upcoming = live.filter((s) => (s.state === 'sent' || s.state === 'adopted') && s.date >= run.today && s.date <= lastDay);
  let fixed = 0;
  for (const doc of upcoming) {
    if (Date.now() - run.started > run.budget) break;
    try {
      const day = await lookup(doc.date);
      if (!day.ok) continue;
      const entry = day.list.find((o) => (doc.optimoId && o.id === doc.optimoId) || (doc.optimoOrderNo && o.orderNo === doc.optimoOrderNo));
      if (!entry?.address || !hasCoordinates(entry)) continue;
      const seen: Pin = { address: entry.address, lat: entry.lat, lng: entry.lng };
      const verdict = judgePin(doc.pin, seen);
      if (verdict === 'ok') continue;
      if (verdict !== 'stale') {
        await stops.updateOne({ stopKey: doc.stopKey }, { $set: { pin: seen } });
        continue;
      }
      const spot = await geocodeAddress(seen.address);
      if (!spot) {
        console.error('[optimoroute] pin check: address could not be placed', { orderNo: doc.optimoOrderNo });
        continue;
      }
      if (!pinNeedsMove(seen, spot)) {
        await stops.updateOne({ stopKey: doc.stopKey }, { $set: { pin: { ...seen, lat: spot.lat, lng: spot.lng } } });
        continue;
      }
      const moved = await setStopPin({ id: doc.optimoId, orderNo: doc.optimoOrderNo || undefined }, { address: seen.address, locationName: entry.name ?? '', lat: spot.lat, lng: spot.lng });
      if (moved.ok) {
        await stops.updateOne({ stopKey: doc.stopKey }, { $set: { pin: { address: seen.address, lat: spot.lat, lng: spot.lng }, pinFixedAt: run.now } });
        fixed++;
        console.warn('[optimoroute] pin check: moved a stop pin to its new address', { orderNo: doc.optimoOrderNo, date: doc.date });
      } else {
        console.error('[optimoroute] pin check: could not move the pin', { orderNo: doc.optimoOrderNo, code: moved.code });
      }
    } catch (error) {
      console.error('[optimoroute] pin check failed', error instanceof Error ? error.message : String(error));
    }
  }
  return fixed;
}

/**
 * A stop shared by two orders of the same customer is created by whichever sync claims it first; the other order's summary then
 * says "in_progress" and was never refreshed, so the admin's OptimoRoute column missed that day. This rewrites such a summary
 * entry from the stop record itself (sent / adopted / failed / removed). Entries whose stop is still being made stay as they are.
 */
export async function refreshStaleSummaries(options: { dryRun?: boolean; limit?: number } = {}): Promise<{ checked: number; fixed: number }> {
  const orders = await db.getCollectionForOperations<Record<string, unknown>>('orders');
  const stops = await stopsCollection();
  const stale = await orders.find({ 'optimo.stops.result': { $in: ['in_progress', 'pending'] } }).project({ orderId: 1, optimo: 1 }).limit(options.limit ?? 300).toArray();
  let fixed = 0;
  for (const order of stale) {
    const orderId = String(order.orderId);
    const current = ((order.optimo as { stops?: Array<{ date?: string; result?: string; orderNo?: string; error?: string }> } | undefined)?.stops ?? []);
    const docs = await stops.find({ orderIds: orderId }).toArray();
    let changed = false;
    const next = current.map((entry) => {
      if (entry.result !== 'in_progress' && entry.result !== 'pending') return entry;
      const doc = docs.find((d) => d.date === entry.date);
      const result = doc?.state === 'sent' ? (doc.verifyNeeded && !doc.verifiedAt ? 'pending' : 'sent') : doc?.state === 'adopted' ? 'adopted' : doc?.state === 'failed' ? 'failed' : doc?.state === 'removed' ? 'removed' : undefined;
      if (!doc || !result || result === entry.result) return entry;
      changed = true;
      return { date: entry.date, result, orderNo: doc.optimoOrderNo || entry.orderNo, ...(result === 'failed' && doc.lastError ? { error: String(doc.lastError).slice(0, 200) } : {}) };
    });
    if (!changed) continue;
    fixed++;
    if (options.dryRun) continue;
    const relevant = next.filter((e) => e.result !== 'past');
    const failed = relevant.some((e) => e.result === 'failed' || e.result === 'remove_failed');
    const pending = relevant.some((e) => e.result === 'pending' || e.result === 'in_progress');
    const state = failed ? 'failed' : relevant.length > 0 && relevant.every((e) => e.result === 'removed') ? 'removed' : pending ? 'pending' : 'sent';
    await orders.updateOne({ orderId }, { $set: { 'optimo.stops': next, 'optimo.state': state } });
  }
  return { checked: stale.length, fixed };
}

/** A stop OptimoRoute accepted but that is still not visible there after this long is treated as failed (it is retried, and support hears about it). */
const NOT_VISIBLE_AFTER_MS = 15 * 60 * 1000;

/**
 * Confirms the stops OptimoRoute accepted: reads each day once, marks the ones it can see as verified (the order then says "In
 * OptimoRoute"), and turns the ones still missing after 15 minutes into failures so they are retried and support is told.
 */
export async function verifyPendingStops(options: { now?: Date } = {}): Promise<{ checked: number; verified: number; missing: number }> {
  const out = { checked: 0, verified: 0, missing: 0 };
  if (optimoMode() !== 'on') return out;
  const now = options.now ?? new Date();
  const stops = await stopsCollection();
  const pending = await stops.find({ state: 'sent', verifyNeeded: true, verifiedAt: { $exists: false }, date: { $gte: pacificToday(now) } }).limit(200).toArray();
  out.checked = pending.length;
  const lookup = dayLookup();
  for (const date of [...new Set(pending.map((p) => p.date))]) {
    const seen = await lookup(date);
    if (!seen.ok) continue;
    for (const doc of pending.filter((p) => p.date === date)) {
      const visible = seen.list.some((o) => (doc.optimoOrderNo && o.orderNo === doc.optimoOrderNo) || (doc.optimoId && o.id === doc.optimoId));
      if (visible) {
        await stops.updateOne({ stopKey: doc.stopKey }, { $set: { verifiedAt: now, updatedAt: now } });
        out.verified++;
      } else if (now.getTime() - (doc.updatedAt ?? doc.createdAt ?? now).getTime() > NOT_VISIBLE_AFTER_MS) {
        await stops.updateOne({ stopKey: doc.stopKey }, { $set: { state: 'failed', lastError: 'Accepted by OptimoRoute but not showing there after 15 minutes', updatedAt: now }, $inc: { attempts: 1 }, $unset: { verifyNeeded: '' } });
        out.missing++;
      }
    }
  }
  if (out.verified > 0 || out.missing > 0) await refreshStaleSummaries().catch(() => undefined);
  return out;
}

/** Tries again, within minutes, the stops that failed (the 30-minute check used to be the only retry). */
export async function retryFailedStops(options: { now?: Date; limit?: number } = {}): Promise<{ orders: number }> {
  if (optimoMode() !== 'on') return { orders: 0 };
  const now = options.now ?? new Date();
  const stops = await stopsCollection();
  const failed = await stops.find({ state: 'failed', date: { $gte: pacificToday(now) }, attempts: { $lt: 8 }, updatedAt: { $lt: new Date(now.getTime() - 2 * 60 * 1000) } }).limit(options.limit ?? 20).toArray();
  const orderIds = [...new Set(failed.flatMap((f) => f.orderIds))].slice(0, options.limit ?? 20);
  const lookup = dayLookup();
  for (const orderId of orderIds) await syncOrder(orderId, { now, lookup });
  return { orders: orderIds.length };
}

/** Everything the 5-minute job does for OptimoRoute stops: confirm the new ones, retry the failed ones, refresh the order summaries. */
export async function runStopChecks(options: { now?: Date } = {}): Promise<{ verified: number; missing: number; retried: number; refreshed: number }> {
  const verify = await verifyPendingStops(options);
  const retry = await retryFailedStops(options);
  const refreshed = optimoMode() === 'on' ? (await refreshStaleSummaries()).fixed : 0;
  return { verified: verify.verified, missing: verify.missing, retried: retry.orders, refreshed };
}

export interface DatePreview {
  date: string;
  /** Stops we would have for that day (paid orders, one per customer) */
  ourStops: number;
  /** Orders OptimoRoute has for that day */
  inOptimoRoute: number;
  /** Already sent or adopted by this sync */
  recorded: number;
  /** Not in OptimoRoute yet: would be created */
  wouldCreate: string[];
  /** Already in OptimoRoute (same phone + street), would be adopted */
  wouldAdopt: string[];
  /** In OptimoRoute but no paid order of ours behind it (extra stops, e.g. added by hand) */
  onlyInOptimoRoute: number;
}

/**
 * Read-only comparison of one delivery day: our paid orders against what OptimoRoute has. Works whenever the API key
 * exists, whatever the sync mode, and writes nothing anywhere.
 */
export async function previewDate(date: string): Promise<DatePreview | { error: string }> {
  const read = await db.read<Order>('orders', {
    status: { $ne: 'cancelled' },
    $and: [{ $or: ROUTE_ORDER_PAYMENT_CLAUSES }, { $or: [{ 'items.deliveryDate': date }, { 'items.actualDeliveryDate': date }] }],
  } as never, { limit: 500 } as never);
  const orders = ((read.success ? read.data ?? [] : []) as Order[]).filter((o) => deliveryDaysOf(o).some((d) => d.date === date));
  const byKey = new Map<string, Order>();
  for (const order of orders) {
    const key = stopKeyFor(order, date);
    if (!byKey.has(key)) byKey.set(key, order);
  }
  const existing = await searchOrdersForDate(date);
  if (!existing.ok) return { error: `${existing.code ?? ''} ${existing.message ?? ''}`.trim() || 'Could not read OptimoRoute' };
  const stops = await stopsCollection();
  const known = await stops.find({ stopKey: { $in: [...byKey.keys()] } }).toArray();
  const recorded = new Set(known.filter((k) => k.state === 'sent' || k.state === 'adopted').map((k) => k.stopKey));
  const wouldCreate: string[] = [];
  const wouldAdopt: string[] = [];
  const matchedOptimo = new Set<ExistingOptimoOrder>();
  for (const [key, order] of byKey) {
    const match = findExistingStop(existing.data ?? [], order);
    if (match) matchedOptimo.add(match);
    if (recorded.has(key)) continue;
    (match ? wouldAdopt : wouldCreate).push(order.orderId);
  }
  return {
    date,
    ourStops: byKey.size,
    inOptimoRoute: (existing.data ?? []).length,
    recorded: recorded.size,
    wouldCreate,
    wouldAdopt,
    onlyInOptimoRoute: (existing.data ?? []).filter((o) => !matchedOptimo.has(o)).length,
  };
}
