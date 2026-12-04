import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';
import { loadMenu } from '@/lib/server/menu/loadMenu';
import { buildCategoryPages } from '@/lib/categoryPages';

// the category pages follow the live menu
export const dynamic = 'force-dynamic';

/** The public pages. Customer-only pages (account, cart, checkout, pay) are left out on purpose. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const categories = buildCategoryPages(await loadMenu('sitemap'));
  return [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE_URL}/idli-dosa-batter`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE_URL}/menu`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    ...categories.map((p) => ({ url: `${SITE_URL}/menu/${p.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.8 })),
    { url: `${SITE_URL}/faqs`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/catering`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
