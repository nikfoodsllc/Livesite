import { ObjectId } from 'mongodb';
import { db } from '@/lib/server/db';
import { getOrderableDayWiseDateStrings } from '@/lib/server/availableDates';

/**
 * Locked rows repeat every week: when next week's days are switched on, the locked items are put on them straight away,
 * before the new week's menu is uploaded. So once this week's last day-wise day closes (its 1 PM cutoff the day before),
 * the Food Menu would show only those repeated items. Rule (user, 2026-12-03): a day-wise category whose OPEN days hold
 * nothing but its own locked-row items is waiting for its new menu. Customers do not see it and cannot order from it,
 * until an item that is not a locked row is put on an open day (the new menu is uploaded).
 * The category's own Available switch in the admin is not changed.
 */
export function isWaitingForNewMenu(lockedItemIds: readonly string[], itemIdsOnOpenDays: readonly string[]): boolean {
  if (lockedItemIds.length === 0) return false; // no locked rows: nothing is repeated, the normal rules apply
  const locked = new Set(lockedItemIds.map(String));
  return itemIdsOnOpenDays.every((id) => locked.has(String(id)));
}

const str = (value: unknown): string => String((value as { toString(): string } | undefined)?.toString?.() ?? value);

/**
 * Ids of the day-wise categories waiting for their new menu right now (see isWaitingForNewMenu). Used by checkout so an
 * item from a cart that was filled before the menu went away cannot be ordered. Returns an empty set when anything
 * cannot be read (never block a sale for that).
 */
export async function loadWaitingCategoryIds(): Promise<Set<string>> {
  const waiting = new Set<string>();
  try {
    const categories = await db.read<{ _id: unknown; dayWiseLockedItemIds?: unknown[] }>('foodcategories', {
      listingType: 'day-wise',
      'dayWiseLockedItemIds.0': { $exists: true },
    } as never);
    if (!categories.success || !categories.data || categories.data.length === 0) return waiting;
    const openDays = await getOrderableDayWiseDateStrings();
    const ids = categories.data.map((c) => str(c._id)).filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
    const mappings =
      openDays.length === 0
        ? { success: true as const, data: [] as Array<{ categoryId?: unknown; foodItemId?: unknown }> }
        : await db.read<{ categoryId?: unknown; foodItemId?: unknown }>('categoryfoodmapping', {
            categoryId: { $in: ids.map((id) => new ObjectId(id)) },
            mappingType: 'DAY_WISE',
            day: { $in: openDays },
          } as never);
    if (!mappings.success || !mappings.data) return waiting;
    const itemIds = Array.from(new Set(mappings.data.map((m) => str(m.foodItemId)).filter((id) => /^[0-9a-fA-F]{24}$/.test(id))));
    // only items that are really on the menu count (the same filter as the menu)
    const shown = new Set<string>();
    if (itemIds.length > 0) {
      const items = await db.read<{ _id: unknown }>('fooditems', {
        _id: { $in: itemIds.map((id) => new ObjectId(id)) },
        available: true,
        isDraft: { $ne: true },
      } as never, { projection: { _id: 1 } } as never);
      if (!items.success || !items.data) return waiting;
      for (const i of items.data) shown.add(str(i._id));
    }
    for (const c of categories.data) {
      const id = str(c._id);
      const onOpenDays = mappings.data.filter((m) => str(m.categoryId) === id).map((m) => str(m.foodItemId)).filter((i) => shown.has(i));
      if (isWaitingForNewMenu((c.dayWiseLockedItemIds ?? []).map(String), onOpenDays)) waiting.add(id);
    }
  } catch (error) {
    console.error('loadWaitingCategoryIds failed:', error);
    return new Set();
  }
  return waiting;
}

/**
 * User rule (2026-12-03): when the week's menu is over, the category itself is switched to Unavailable (the same switch an admin
 * uses), so the admin shows it too. Kunal switches it back on himself when the new menu is ready: this never switches anything on.
 * Run every few minutes by /api/cron/food-menu. The switch-off is recorded on the category (autoUnavailableAt/Reason).
 * If someone switches it on while its open days still hold only locked rows, the next run switches it off again.
 */
export async function switchOffWaitingCategories(now: Date = new Date()): Promise<{ checked: number; switchedOff: string[] }> {
  const waiting = await loadWaitingCategoryIds();
  const switchedOff: string[] = [];
  for (const id of waiting) {
    const result = await db.updateOne(
      'foodcategories',
      { _id: new ObjectId(id), isDraft: { $ne: true } } as never,
      { $set: { isDraft: true, autoUnavailableAt: now, autoUnavailableReason: 'week menu over: open days hold only locked rows', updatedAt: now } } as never
    );
    if (result.success && result.modifiedCount) switchedOff.push(id);
  }
  return { checked: waiting.size, switchedOff };
}
