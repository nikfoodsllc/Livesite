/**
 * Fields the admin panel keeps on a document for its own reporting. The customer site must never
 * return them (not in the menu, the cart, an order snapshot or anywhere else), so every database read
 * removes them before the document goes any further.
 *
 *  - fooditems.preparationType: 'cooked' | 'ready_to_eat', how the kitchen prepares the item.
 *  - fooditems.sticker: 'yes' | 'no', whether the item's orders get a packing sticker (Kitchen Report).
 *  - fooditems.splitSticker: 'yes' | 'no', whether its stickers are one per box (Kitchen Report).
 *  - fooditems.heatingInstructions: string, the heating / storage line printed on its sticker (Kitchen Report).
 *  - fooditems.recipeLines: array, the hidden recipe items (raita, chutney) that go with the item and how much per size, used by the kitchen counts.
 *  - fooditems.unitQuantity: number, how many pieces one order of a flat item makes ("2 Makki Roti" = 2), used by the kitchen counts.
 *  - fooditems.biteTheory: boolean, a Bite Theory (BT) item; the Kitchen Dashboard lists these together.
 */
export const ADMIN_ONLY_FIELDS: Record<string, readonly string[]> = {
  fooditems: ['preparationType', 'sticker', 'splitSticker', 'heatingInstructions', 'unitQuantity', 'recipeLines', 'biteTheory'],
};

/** The same document without the admin-only fields of its collection (the input is not changed). */
export function withoutAdminOnlyFields<T>(collectionName: string, doc: T): T {
  const fields = ADMIN_ONLY_FIELDS[collectionName];
  if (!fields || !doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
  if (!fields.some((f) => Object.prototype.hasOwnProperty.call(doc, f))) return doc;
  const copy = { ...(doc as Record<string, unknown>) };
  for (const f of fields) delete copy[f];
  return copy as T;
}
