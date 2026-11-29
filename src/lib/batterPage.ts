/** Data for the /idli-dosa-batter page (a search landing page): the batter items from the live menu, and a few plain answers. */

export interface BatterItem {
  name: string;
  price: number;
  description: string;
  image: string | null;
  soldOut: boolean;
}

interface MenuLike {
  categories?: Array<{ _id?: unknown; name?: string; children?: Array<{ _id?: unknown; name?: string }> }>;
  categoryItems?: Record<string, { name?: string; foodItems?: Array<Record<string, unknown>> | null }>;
}

const BATTER = /batter/i;

/** Batter items (any category whose name says batter, incl. sub-categories) and the top category to open on the menu. */
export function findBatter(menu: MenuLike | null | undefined): { items: BatterItem[]; categoryId: string | null } {
  if (!menu) return { items: [], categoryId: null };
  const parent = (menu.categories ?? []).find(
    (c) => BATTER.test(String(c.name ?? '')) || (c.children ?? []).some((ch) => BATTER.test(String(ch.name ?? ''))),
  );
  const seen = new Set<string>();
  const items: BatterItem[] = [];
  for (const cat of Object.values(menu.categoryItems ?? {})) {
    if (!BATTER.test(String(cat?.name ?? ''))) continue;
    for (const it of cat.foodItems ?? []) {
      const name = String(it.name ?? '').trim();
      const price = Number(it.price);
      // switched-off items are not on the menu; sold-out ones stay visible as Out of stock
      if (!name || it.available === false || !(price > 0) || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      items.push({
        name,
        price,
        description: String(it.description ?? '').replace(/\s+/g, ' ').trim(),
        image: typeof it.url === 'string' && it.url.startsWith('https://') ? it.url : null,
        soldOut: it.soldOut === true,
      });
    }
  }
  return { items, categoryId: parent?._id ? String(parent._id) : null };
}

/** Short answers, only facts the site already states (FAQs, item descriptions). */
export function batterFaq(): Array<{ question: string; answer: string }> {
  return [
    {
      question: 'Do you deliver idli and dosa batter near me?',
      answer:
        'We deliver across the greater Seattle area, Monday through Friday, between 2:00 PM and 8:30 PM. Enter your zip code on the menu to check your address.',
    },
    {
      question: 'What is in your batter?',
      answer: 'Freshly prepared, stone-ground batter with no preservatives, in 32 oz boxes. Use it for soft idli, crispy dosa or uttapam.',
    },
    {
      question: 'Is there a minimum order?',
      answer: 'Yes, the minimum depends on your delivery address and starts at $20. You can add batter to any order.',
    },
  ];
}
