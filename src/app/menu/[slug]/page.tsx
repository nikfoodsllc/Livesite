import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SeoLanding from '@/components/seo/SeoLanding';
import { loadMenu } from '@/lib/server/menu/loadMenu';
import { getDeliveryZipcodes } from '@/lib/server/deliveryZips';
import { SITE_NAME, SITE_URL, organizationJsonLd } from '@/lib/seo';
import { BATTER_PAGE, buildCategoryPages, deliveryFaq, pageDescription, pageTitle } from '@/lib/categoryPages';

// prices, sold-out state and which categories exist follow the live menu
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

async function findPage(slug: string) {
  const menu = await loadMenu('category page');
  const pages = buildCategoryPages(menu);
  return { page: pages.find((p) => p.slug === slug) ?? null, pages };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const { page } = await findPage(slug);
  if (!page) return { title: 'Not found', robots: { index: false } };
  const title = pageTitle(page.name);
  const description = pageDescription(page);
  return {
    title: { absolute: `${title} | ${SITE_NAME}` },
    description,
    alternates: { canonical: `/menu/${page.slug}` },
    openGraph: { title, description, url: `${SITE_URL}/menu/${page.slug}`, type: 'website', ...(page.items[0]?.image ? { images: [page.items[0].image] } : {}) },
  };
}

export default async function CategoryPage({ params }: Params) {
  const { slug } = await params;
  const [{ page, pages }, zips] = await Promise.all([findPage(slug), getDeliveryZipcodes()]);
  if (!page) notFound();
  const related = [
    { name: BATTER_PAGE.name, href: BATTER_PAGE.path },
    ...pages.filter((p) => p.slug !== page.slug).map((p) => ({ name: p.name, href: `/menu/${p.slug}` })),
  ];
  return (
    <SeoLanding
      heading={`${page.name} in Seattle`}
      blurb={page.blurb}
      path={`/menu/${page.slug}`}
      items={page.items}
      faq={deliveryFaq(page.name)}
      orderHref={`/?category=${page.menuCategoryId}`}
      orderLabel="Order now"
      extraLd={[organizationJsonLd(zips)]}
      related={related}
    />
  );
}
