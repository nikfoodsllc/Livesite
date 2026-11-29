/** Search landing pages, one per menu category (sub-categories, or a top category that holds items itself). Built from the live menu. */
import type { BatterItem } from './batterPage';

export type PageItem = BatterItem;

export interface CategoryPage {
  slug: string;
  name: string;
  /** short line under the heading (the category's own description, else its parent's) */
  blurb: string;
  items: PageItem[];
  /** top category to open on the home menu */
  menuCategoryId: string;
}

interface CatMeta { _id?: unknown; name?: string; description?: string; children?: CatMeta[] }
interface CatItems {
  name?: string;
  description?: string;
  foodItems?: Array<Record<string, unknown>> | null;
  dayWiseItems?: Record<string, Array<Record<string, unknown>>> | null;
}
interface MenuLike {
  categories?: CatMeta[];
  categoryItems?: Record<string, CatItems>;
}

/** Batter has its own hand-made page (/idli-dosa-batter). */
export const BATTER_PAGE = { slug: 'idli-dosa-batter', path: '/idli-dosa-batter', name: 'Idli & Dosa Batter' };
const BATTER = /batter/i;

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cleanText(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

/** Items of one category: flat items plus every dish on any open day, each once; switched-off items left out, sold-out kept. */
export function itemsOf(cat: CatItems | undefined): PageItem[] {
  if (!cat) return [];
  const raw = [...(cat.foodItems ?? []), ...Object.values(cat.dayWiseItems ?? {}).flat()];
  const seen = new Set<string>();
  const out: PageItem[] = [];
  for (const it of raw) {
    const name = cleanText(it?.name);
    const portionPrices = Array.isArray(it?.portionPrices) ? (it.portionPrices as unknown[]).map(Number).filter((n) => n > 0) : [];
    const price = portionPrices.length ? Math.min(...portionPrices) : Number(it?.price);
    if (!name || it.available === false || !(price > 0) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({
      name,
      price,
      description: cleanText(it.description),
      image: typeof it.url === 'string' && it.url.startsWith('https://') ? it.url : null,
      soldOut: it.soldOut === true,
    });
  }
  return out;
}

/** Every category page that has at least one item. Slugs are unique (a later duplicate name is skipped). */
export function buildCategoryPages(menu: MenuLike | null | undefined): CategoryPage[] {
  if (!menu) return [];
  const pages: CategoryPage[] = [];
  const used = new Set<string>([BATTER_PAGE.slug]);
  const add = (cat: CatMeta, parent: CatMeta) => {
    const name = cleanText(cat.name);
    if (!name || BATTER.test(name)) return;
    const slug = slugify(name);
    if (!slug || used.has(slug)) return;
    const items = itemsOf(menu.categoryItems?.[String(cat._id)]);
    if (items.length === 0) return;
    used.add(slug);
    pages.push({
      slug,
      name,
      blurb: cleanText(cat.description) || cleanText(parent.description),
      items,
      menuCategoryId: String(parent._id),
    });
  };
  for (const parent of menu.categories ?? []) {
    add(parent, parent);
    for (const child of parent.children ?? []) add(child, parent);
  }
  return pages;
}

export function pageTitle(name: string): string {
  return `${name} Delivered in Seattle`;
}

export function pageDescription(page: CategoryPage): string {
  const examples = page.items.slice(0, 3).map((i) => i.name).join(', ');
  const base = page.blurb ? `${page.blurb.replace(/[.\s]+$/, '')}. ` : '';
  return `${base}Order ${examples}${page.items.length > 3 ? ' and more' : ''} from NikFoods, delivered across the greater Seattle area.`.slice(0, 300);
}

/** The same plain answers on every page (facts the FAQs already state). */
export function deliveryFaq(name: string): Array<{ question: string; answer: string }> {
  return [
    {
      question: `Do you deliver ${name.toLowerCase()} near me?`,
      answer:
        'We deliver across the greater Seattle area, Monday through Friday, between 2:00 PM and 8:30 PM. Enter your zip code on the menu to check your address.',
    },
    {
      question: 'Is there a minimum order?',
      answer: 'Yes, the minimum depends on your delivery address and starts at $20.',
    },
  ];
}
