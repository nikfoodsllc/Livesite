import { Cart, CartDay, CartItem, SpiceLevel } from '@/types/cart';
import { FoodItem } from '@/types/food';
import { comboNeedsOverallSpice, comboSpiceKey, getOptionSpice, getSectionSpice, isComboSpiceKey, isPerItemSpice, optionSpiceKey, optionSpiceLevels, sectionOwnsSpice } from '@/lib/comboSpice';
import {
  calculateCartClubbing,
  calculateCartSubtotal,
  calculateDayTotal,
  calculateItemCount,
  calculateTax,
  DEFAULT_MIN_CART_VALUE,
  getPlatformFee,
} from '@/lib/cartLogic';
import { parseCustomTip } from '@/lib/orderHelpers';

/**
 * Builds the cart of an order an admin enters for a customer (a phone or in-person order).
 *
 * The browser never sends prices: every unit price is worked out here from the menu item itself, with the same
 * rules the customer site uses (portion price, plus the eco container charge, plus priced combo choices), so an
 * admin order is totalled exactly like a website order. The totals reuse the shared cart logic.
 */

/** One line the admin picked: which item, on which delivery day, and how it is customised. */
export interface OfflineLineInput {
  /** Delivery (menu) day, 'YYYY-MM-DD' */
  date: string;
  /** The day this item is delivered, when it is not the menu day (never before it). 'YYYY-MM-DD' */
  deliverOn?: string;
  foodItemId: string;
  quantity: number;
  /** Portion label exactly as the item lists it ('16Oz') */
  selectedPortion?: string;
  selectedSpiceLevel?: string;
  isEcoFriendlyContainer?: boolean;
  /** { comboSectionId: [chosen option ids] } */
  comboSelections?: Record<string, string[]>;
  notes?: string;
  /**
   * The admin typed another price for ONE of this item (dollars). It replaces the menu price of the item with its size and combo
   * choices; the eco container charge, when chosen, is still added on top. The menu price is kept on the order as `priceEditedFrom`.
   */
  unitPrice?: number;
}

export interface OfflineAddressInput {
  street_address: string;
  apartment?: string;
  city: string;
  state?: string;
  postal_code: string;
  /** Gate / entrance code */
  entrance?: string;
  /** Delivery instructions */
  floor?: string;
  landmark?: string;
}

export interface LineProblem {
  index: number;
  message: string;
}

export const MAX_LINE_QUANTITY = 99;
export const MAX_NOTE_CHARS = 300;
/** The highest price an admin may type for one item */
export const MAX_EDITED_PRICE = 10000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Weekday name ('Wednesday') of a 'YYYY-MM-DD' calendar date. */
export function weekdayOf(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

const money = (n: number) => Math.round(n * 100 + 1e-9) / 100;

/**
 * Checks one line against its menu item and works out its unit price.
 * Returns the problem (a sentence for the admin) or the finished cart item.
 */
export function priceLine(
  line: OfflineLineInput,
  item: FoodItem,
  index: number,
  listingType?: 'flat' | 'day-wise'
): { item: CartItem } | { problem: string } {
  const name = item.name;
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_LINE_QUANTITY) {
    return { problem: `${name}: quantity must be a whole number from 1 to ${MAX_LINE_QUANTITY}` };
  }
  if (line.notes && line.notes.length > MAX_NOTE_CHARS) {
    return { problem: `${name}: the note is too long (${MAX_NOTE_CHARS} characters at most)` };
  }

  // an item sold only by size has no base price: the size's price is the price
  let unitPrice = Number(item.price);

  // portion: the label must be one the item lists; its price replaces the base price
  let selectedPortionPrice: number | undefined;
  const portions = item.portions ?? [];
  if (portions.length > 0) {
    if (!line.selectedPortion) return { problem: `${name}: choose a size` };
    const at = portions.indexOf(line.selectedPortion);
    if (at < 0) return { problem: `${name}: "${line.selectedPortion}" is not a size of this item` };
    const portionPrice = item.portionPrices?.[at];
    if (portionPrice !== undefined && portionPrice !== null) {
      selectedPortionPrice = Number(portionPrice);
      unitPrice = selectedPortionPrice;
    }
  } else if (line.selectedPortion) {
    return { problem: `${name}: this item has no sizes` };
  }

  if (!(unitPrice >= 0)) return { problem: `${name}: this item has no price` };

  // spice level
  let selectedSpiceLevel: SpiceLevel | undefined;
  if (item.hasSpiceLevel) {
    const levels = item.spiceLevel ?? [];
    if (levels.length > 0) {
      // a combo whose sections all have their own spice choice has no single level
      if (!line.selectedSpiceLevel && comboNeedsOverallSpice(item)) return { problem: `${name}: choose a spice level` };
      if (line.selectedSpiceLevel && !levels.includes(line.selectedSpiceLevel)) {
        return { problem: `${name}: "${line.selectedSpiceLevel}" is not a spice level of this item` };
      }
      if (line.selectedSpiceLevel) selectedSpiceLevel = line.selectedSpiceLevel as SpiceLevel;
    }
  } else if (line.selectedSpiceLevel) {
    return { problem: `${name}: this item has no spice level` };
  }

  // eco container
  let ecoContainerCharge: number | undefined;
  if (line.isEcoFriendlyContainer) {
    if (!item.isEcoFriendlyContainer) return { problem: `${name}: this item has no eco container option` };
    ecoContainerCharge = Number(item.ecoContainerCharge) || 0;
    unitPrice += ecoContainerCharge;
  }

  // combo choices: sections the item defines, within each section's minimum and maximum
  const comboSelections: Record<string, string[]> = {};
  if (item.hasCombo && item.sections?.length) {
    for (const section of item.sections) {
      const chosen = [...new Set(line.comboSelections?.[section._id] ?? [])];
      const optionIds = new Set(section.selectedItems.map((o) => o._id));
      const unknown = chosen.find((id) => !optionIds.has(id));
      if (unknown) return { problem: `${name}: an option picked for "${section.title}" is not part of this combo` };
      const min = section.isRequired ? Math.max(section.minSelection || 0, 1) : section.minSelection || 0;
      if (chosen.length < min) {
        return { problem: `${name}: choose at least ${min} for "${section.title}"` };
      }
      if (section.maxSelection && chosen.length > section.maxSelection) {
        return { problem: `${name}: choose no more than ${section.maxSelection} for "${section.title}"` };
      }
      if (chosen.length > 0) comboSelections[section._id] = chosen;
      // a section the customer picks spice for on its own: one level from the combo's list
      if (!isPerItemSpice(item) && sectionOwnsSpice(section) && item.hasSpiceLevel && (item.spiceLevel?.length ?? 0) > 0 && chosen.length > 0) {
        const level = getSectionSpice(line.comboSelections, section._id);
        if (!level) return { problem: `${name}: choose a spice level for "${section.title}"` };
        if (!item.spiceLevel?.includes(level)) return { problem: `${name}: "${level}" is not a spice level of this item` };
        comboSelections[comboSpiceKey(section._id)] = [level];
      }
      for (const id of chosen) {
        const option = section.selectedItems.find((o) => o._id === id);
        if (option && option.price > 0) unitPrice += option.price;
        // a combo that asks for spice per item: every picked item that can have spice needs one of its levels
        if (option && isPerItemSpice(item)) {
          const levels = optionSpiceLevels(item, option);
          if (levels.length > 0) {
            const level = getOptionSpice(line.comboSelections, section._id, id);
            if (!level) return { problem: `${name}: choose a spice level for ${option.item?.name ?? 'an item'}` };
            if (!levels.includes(level)) return { problem: `${name}: "${level}" is not a spice level of ${option.item?.name ?? 'this item'}` };
            comboSelections[optionSpiceKey(section._id, id)] = [level];
          }
        }
      }
    }
    const unexpected = Object.keys(line.comboSelections ?? {}).filter((id) => !isComboSpiceKey(id)).find((id) => !item.sections?.some((s) => s._id === id));
    if (unexpected) return { problem: `${name}: a combo section that does not exist was sent` };
  } else if (line.comboSelections && Object.keys(line.comboSelections).filter((id) => !isComboSpiceKey(id)).length > 0) {
    return { problem: `${name}: this item is not a combo` };
  }

  // the admin typed another price: it replaces the price worked out from the menu (the eco charge stays on top)
  let priceEditedFrom: number | undefined;
  if (line.unitPrice !== undefined && line.unitPrice !== null) {
    const typed = Number(line.unitPrice);
    if (!Number.isFinite(typed) || typed < 0 || typed > MAX_EDITED_PRICE) return { problem: `${name}: the price must be between $0 and $${MAX_EDITED_PRICE}` };
    const menuPrice = money(unitPrice - (ecoContainerCharge ?? 0));
    const edited = money(typed);
    if (edited !== menuPrice) {
      priceEditedFrom = menuPrice;
      unitPrice = money(edited + (ecoContainerCharge ?? 0));
    }
  }

  unitPrice = money(unitPrice);
  const totalPrice = money(unitPrice * line.quantity);
  return {
    item: {
      _id: `offline-${index}`,
      foodItem: item,
      quantity: line.quantity,
      day: weekdayOf(line.date),
      date: line.date,
      selectedSpiceLevel,
      selectedPortion: portions.length > 0 ? line.selectedPortion : undefined,
      selectedPortionPrice,
      isEcoFriendlyContainer: line.isEcoFriendlyContainer ? true : undefined,
      ecoContainerCharge,
      comboSelections: Object.keys(comboSelections).length > 0 ? comboSelections : undefined,
      notes: line.notes?.trim() || undefined,
      listingType,
      ...(priceEditedFrom !== undefined ? { priceEditedFrom } : {}),
      price: unitPrice,
      subtotal: totalPrice,
      totalPrice,
    },
  };
}

export interface OfflineTotals {
  /** What the items cost before any discount */
  subtotal: number;
  /** Dollars off, 0 when none (never more than the subtotal) */
  discount: number;
  platformFee: number;
  deliveryFee: number;
  tax: number;
  tip: number;
  total: number;
}

/** Tip choices on the checkout page are a percentage of the subtotal. */
export const TIP_PERCENTAGES = [0, 5, 10, 15] as const;

export interface BuiltOfflineCart {
  cart: Cart;
  totals: OfflineTotals;
  minOrderValue: number;
  deliveryMessages: string[];
  /** Delivery days whose total is under the area's minimum: only a note for the admin, nothing is blocked or combined */
  belowMinimum: Array<{ date: string; total: number }>;
}

/**
 * Groups the priced items by day, applies the cart clubbing rule (a day under the minimum is combined with the
 * next one) and totals the order. `waivePlatformFee` drops the Platform Fee (and the tax that would be charged on it).
 */
export function buildOfflineCart(params: {
  items: CartItem[];
  address: OfflineAddressInput;
  minOrderValue?: number;
  tipPercentage: number;
  /** A tip typed in dollars; used instead of the percentage when present */
  tipAmount?: number;
  waivePlatformFee?: boolean;
  /** Dollars off the order (admin only). The Platform Fee, the tax and the tip are worked out on what is left. */
  discount?: number;
  /** Per item (by its cart id): the day it is delivered when that is not its menu day */
  deliverOnById?: Record<string, string>;
}): BuiltOfflineCart {
  const { items, address, tipPercentage, waivePlatformFee } = params;
  const minOrderValue = params.minOrderValue && params.minOrderValue > 0 ? params.minOrderValue : DEFAULT_MIN_CART_VALUE;

  // one day entry per menu day AND delivery day: items of a menu day that go out on different days are split
  const byDate = new Map<string, CartItem[]>();
  for (const item of items) {
    const key = `${item.date}|${params.deliverOnById?.[item._id] ?? item.date}`;
    byDate.set(key, [...(byDate.get(key) ?? []), item]);
  }

  const cartDays: CartDay[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, dayItems]) => {
      const [date, deliverOn] = key.split('|');
      return { date, deliverOn, dayItems };
    })
    .map(({ date, deliverOn, dayItems }) => ({
      _id: deliverOn === date ? `offline-${date}` : `offline-${date}-${deliverOn}`,
      deliverOn,
      day: weekdayOf(date),
      date,
      items: dayItems,
      subtotal: calculateDayTotal(dayItems),
      dayTotal: calculateDayTotal(dayItems),
      meetsMinimum: false,
    }));

  // Create Order is the admin's master tool: every delivery day is delivered on the date the admin chose. The website's
  // rule that combines a day under the minimum into the next one is not applied (minimum 0 = every day stands alone).
  const clubbing = calculateCartClubbing(cartDays, 0);
  const belowMinimum = cartDays.filter((d) => d.dayTotal < minOrderValue).map((d) => ({ date: d.date, total: d.dayTotal }));
  const days = cartDays.map((day, index) => ({
    ...day,
    deliveryMessage: clubbing.deliveryMessages[index] || undefined,
    meetsMinimum: clubbing.clubbedDays[index]?.meetsMinimum || false,
  }));

  const subtotal = money(calculateCartSubtotal(days));
  // the discount comes off the subtotal first: the fee, the tax and the tip are all worked out on what the customer really pays for the food
  const discount = Math.min(subtotal, Math.max(0, money(Number(params.discount) || 0)));
  const payable = money(subtotal - discount);
  const platformFee = waivePlatformFee ? 0 : getPlatformFee(payable);
  const tax = calculateTax(payable, platformFee);
  const customTip = parseCustomTip(params.tipAmount);
  const tip = customTip !== null ? customTip : money((payable * tipPercentage) / 100);
  const total = money(payable + platformFee + tax + tip);

  const cart: Cart = {
    _id: 'offline-cart',
    userId: 'admin',
    days,
    selectedAddress: {
      _id: 'offline-address',
      addressLine1: address.street_address,
      addressLine2: address.apartment,
      city: address.city,
      state: address.state || 'WA',
      zipCode: address.postal_code,
      landmark: address.landmark,
      entrance: address.entrance,
      floor: address.floor,
      isDefault: false,
    },
    subtotal,
    tax,
    deliveryFee: 0,
    platformFee,
    totalAmount: money(payable + platformFee + tax),
    itemCount: calculateItemCount(days),
    canCheckout: clubbing.canCheckout,
  } as Cart;

  return {
    cart,
    totals: { subtotal, discount, platformFee, deliveryFee: 0, tax, tip, total },
    minOrderValue,
    belowMinimum,
    deliveryMessages: days.filter((d) => d.deliveryMessage).map((d) => d.deliveryMessage!.message),
  };
}

export { DATE_RE };
