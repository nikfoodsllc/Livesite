/**
 * Upsell before checkout: food items the admin marked "Upsell" are offered on a "Room for one more?" screen when the customer
 * goes to checkout (website and mobile app; the app keeps a copy of this file in lib/upsell.ts, keep the two in step).
 *
 * An item is offered only when
 *  - it is marked upsell, available and not sold out (the menu leaves sold-out items out of upsell already),
 *  - it is not in the cart on any day (any options),
 *  - it can be ordered for one of the days already in the cart: a Food Menu (day-wise) item only on a cart day whose menu lists it
 *    and whose day-wise ordering is still open; an anytime (flat) item on a cart day still open for flat items.
 * It can only go on days already in the cart, so the customer's delivery days never change because of it. When it can go on more
 * than one cart day, the customer picks the day (the earliest is chosen to start with).
 */

export interface UpsellMenuItem {
  _id: string;
  name: string;
  price: number;
  upsell?: boolean;
  available?: boolean;
  soldOut?: boolean;
  portions?: string[];
  portionPrices?: number[];
  hasSpiceLevel?: boolean;
  hasCombo?: boolean;
  sections?: unknown[];
  allowInstructions?: boolean;
  [key: string]: unknown;
}

interface MenuCategory {
  listingType?: 'flat' | 'day-wise' | string;
  foodItems?: UpsellMenuItem[];
  dayWiseItems?: Record<string, UpsellMenuItem[]>;
}

interface MenuDate {
  date: string;
  isPast?: boolean;
  flatPastCutoff?: boolean;
  dayWisePastCutoff?: boolean;
  flatCategoryEnabled?: boolean;
  dayWiseCategoryEnabled?: boolean;
}

export interface UpsellMenu {
  categoryItems?: Record<string, MenuCategory>;
  dates?: MenuDate[];
}

export interface UpsellCartDay {
  date: string;
  day: string;
  foodItemIds: string[];
}

export interface UpsellDay {
  date: string;
  day: string;
}

export interface UpsellPick {
  item: UpsellMenuItem;
  /** the default day (the earliest one it can go on) */
  date: string;
  day: string;
  /** every cart day it can go on, earliest first; more than one = the customer picks the day */
  days: UpsellDay[];
  /** the item has choices (size, spice, combo parts, instructions): it opens the item's own options first */
  needsOptions: boolean;
  /** the lowest price a customer can pay for it (portion items: the smallest size) */
  fromPrice: number;
}

export const UPSELL_LIMIT = 8;

/** browser session key: the screen shows once per visit; the order success page clears it so the next order offers it again */
export const UPSELL_SEEN_KEY = 'nikfoods_upsell_seen';

export function needsOptions(item: UpsellMenuItem): boolean {
  return (item.portions?.length ?? 0) > 0 || (item.hasCombo === true && (item.sections?.length ?? 0) > 0) || item.hasSpiceLevel === true || item.allowInstructions === true;
}

export function fromPrice(item: UpsellMenuItem): number {
  const prices = (item.portionPrices ?? []).filter((p) => typeof p === 'number' && p > 0);
  return prices.length > 0 ? Math.min(...prices) : Number(item.price) || 0;
}

const offered = (item: UpsellMenuItem) => item.upsell === true && item.available !== false && item.soldOut !== true;

/** The items to offer, in menu order, at most `limit`. */
export function upsellPicks(menu: UpsellMenu | null | undefined, cartDays: UpsellCartDay[], limit = UPSELL_LIMIT): UpsellPick[] {
  if (!menu?.categoryItems || cartDays.length === 0) return [];
  const inCart = new Set(cartDays.flatMap((d) => d.foodItemIds));
  const dates = new Map((menu.dates ?? []).map((d) => [d.date, d]));
  const days = [...cartDays].sort((a, b) => a.date.localeCompare(b.date));
  const flatOpen = (date: string) => {
    const d = dates.get(date);
    return !!d && !d.isPast && d.flatPastCutoff !== true && d.flatCategoryEnabled !== false;
  };
  const dayWiseOpen = (date: string) => {
    const d = dates.get(date);
    return !!d && !d.isPast && d.dayWisePastCutoff !== true && d.dayWiseCategoryEnabled !== false;
  };

  // every cart day each item can go on, kept in menu order (first time an item is met)
  const found = new Map<string, { item: UpsellMenuItem; dates: Set<string> }>();
  const note = (item: UpsellMenuItem, date: string) => {
    if (inCart.has(item._id) || !offered(item)) return;
    const entry = found.get(item._id) ?? { item, dates: new Set<string>() };
    entry.dates.add(date);
    found.set(item._id, entry);
  };
  for (const category of Object.values(menu.categoryItems)) {
    if (category.listingType === 'day-wise') {
      for (const day of days) {
        if (!dayWiseOpen(day.date)) continue;
        for (const item of category.dayWiseItems?.[day.date] ?? []) note(item, day.date);
      }
    } else {
      for (const item of category.foodItems ?? []) for (const day of days) if (flatOpen(day.date)) note(item, day.date);
    }
  }
  const picks: UpsellPick[] = [];
  for (const { item, dates: on } of found.values()) {
    const options = days.filter((d) => on.has(d.date)).map((d) => ({ date: d.date, day: d.day }));
    if (options.length === 0) continue;
    picks.push({ item, date: options[0].date, day: options[0].day, days: options, needsOptions: needsOptions(item), fromPrice: fromPrice(item) });
  }
  return picks.slice(0, limit);
}

/** "Fri" from a day name such as "Friday". */
export const shortDay = (day: string) => day.slice(0, 3);
