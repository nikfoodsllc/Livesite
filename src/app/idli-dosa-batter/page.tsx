import type { Metadata } from 'next';
import SeoLanding from '@/components/seo/SeoLanding';
import { loadMenu } from '@/lib/server/menu/loadMenu';
import { getDeliveryZipcodes } from '@/lib/server/deliveryZips';
import { SITE_NAME, SITE_URL, organizationJsonLd } from '@/lib/seo';
import { batterFaq, findBatter } from '@/lib/batterPage';
import { buildCategoryPages } from '@/lib/categoryPages';

// prices and sold-out state follow the live menu (cached for up to 5 minutes, like the home page)
export const dynamic = 'force-dynamic';

const TITLE = 'Fresh Idli & Dosa Batter Delivered in Seattle';
const DESCRIPTION =
  'Stone-ground idli and dosa batter with no preservatives, delivered to your door across the greater Seattle area. Order online from NikFoods.';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | ${SITE_NAME}` },
  description: DESCRIPTION,
  alternates: { canonical: '/idli-dosa-batter' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/idli-dosa-batter`, type: 'website' },
};

export default async function BatterPage() {
  const [menu, zips] = await Promise.all([loadMenu('batter page'), getDeliveryZipcodes()]);
  const { items, categoryId } = findBatter(menu);
  const related = buildCategoryPages(menu).map((p) => ({ name: p.name, href: `/menu/${p.slug}` }));
  return (
    <SeoLanding
      heading="Fresh Idli & Dosa Batter in Seattle"
      blurb="Stone-ground, no preservatives, delivered to your door."
      path="/idli-dosa-batter"
      items={items}
      faq={batterFaq()}
      orderHref={categoryId ? `/?category=${categoryId}` : '/'}
      orderLabel="Order batter"
      extraLd={[organizationJsonLd(zips)]}
      related={related}
    />
  );
}
