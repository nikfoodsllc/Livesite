import type { Metadata } from 'next';
import { Box, Button, Container, Typography } from '@mui/material';
import Footer from '@/components/layout/Footer';
import { buildHomeMenu, type HomeMenuPayload } from '@/lib/server/menu/buildHomeMenu';
import { getCachedHomeMenu, setCachedHomeMenu } from '@/lib/server/menu/homeMenuCache';
import { getDeliveryZipcodes } from '@/lib/server/deliveryZips';
import { SITE_NAME, SITE_URL, jsonLdString, organizationJsonLd } from '@/lib/seo';
import { batterFaq, findBatter } from '@/lib/batterPage';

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

async function loadMenu(): Promise<HomeMenuPayload | null> {
  try {
    const cached = getCachedHomeMenu();
    if (cached) return cached;
    const data = await buildHomeMenu();
    setCachedHomeMenu(data);
    return data;
  } catch (error) {
    console.error('[batter page] could not read the menu', error instanceof Error ? error.message : error);
    return null;
  }
}

export default async function BatterPage() {
  const [menu, zips] = await Promise.all([loadMenu(), getDeliveryZipcodes()]);
  const { items, categoryId } = findBatter(menu);
  const orderHref = categoryId ? `/?category=${categoryId}` : '/';
  const faq = batterFaq();

  const productsLd = items.map((it) => ({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: it.name,
    description: it.description,
    ...(it.image ? { image: it.image } : {}),
    brand: { '@type': 'Brand', name: SITE_NAME },
    offers: {
      '@type': 'Offer',
      price: it.price.toFixed(2),
      priceCurrency: 'USD',
      availability: it.soldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      url: `${SITE_URL}/idli-dosa-batter`,
      areaServed: 'Greater Seattle area, WA',
    },
  }));
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(organizationJsonLd(zips)) }} />
      {productsLd.map((ld, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
      ))}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqLd) }} />

      <Box component="main" sx={{ flex: 1 }}>
        <Container maxWidth="md" sx={{ py: { xs: 4, md: 7 }, px: { xs: 2, sm: 3 } }}>
          <Typography variant="h1" sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, fontWeight: 700, lineHeight: 1.2, mb: 1.5 }}>
            Fresh Idli &amp; Dosa Batter in Seattle
          </Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: { xs: '1rem', md: '1.125rem' }, mb: 3, maxWidth: 620 }}>
            Stone-ground, no preservatives, delivered to your door.
          </Typography>
          <Button href={orderHref} variant="contained" size="large" sx={{ borderRadius: 999, px: 4, mb: { xs: 4, md: 5 } }}>
            Order batter
          </Button>

          {items.length > 0 && (
            <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              {items.map((it) => (
                <Box
                  component="li"
                  key={it.name}
                  sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3, overflow: 'hidden', bgcolor: 'background.paper', opacity: it.soldOut ? 0.6 : 1 }}
                >
                  {it.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.image} alt={it.name} loading="lazy" style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', display: 'block' }} />
                  )}
                  <Box sx={{ p: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, alignItems: 'baseline' }}>
                      <Typography component="h2" sx={{ fontWeight: 600, fontSize: '1.05rem' }}>
                        {it.name}
                      </Typography>
                      <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{it.soldOut ? 'Out of stock' : `$${it.price.toFixed(2)}`}</Typography>
                    </Box>
                    {it.description && (
                      <Typography sx={{ color: 'text.secondary', fontSize: '0.9rem', mt: 0.75 }}>{it.description}</Typography>
                    )}
                  </Box>
                </Box>
              ))}
            </Box>
          )}

          <Box component="section" sx={{ mt: { xs: 5, md: 6 } }}>
            {faq.map((q) => (
              <Box key={q.question} sx={{ mb: 2.5 }}>
                <Typography component="h2" sx={{ fontWeight: 600, fontSize: '1rem' }}>
                  {q.question}
                </Typography>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.95rem', mt: 0.5 }}>{q.answer}</Typography>
              </Box>
            ))}
          </Box>

          <Button href={orderHref} variant="outlined" size="large" sx={{ borderRadius: 999, px: 4, mt: 1 }}>
            See the full menu
          </Button>
        </Container>
      </Box>
      <Footer />
    </Box>
  );
}
