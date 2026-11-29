import { Box, Button, Container, Typography } from '@mui/material';
import Footer from '@/components/layout/Footer';
import { SITE_NAME, SITE_URL, jsonLdString } from '@/lib/seo';
import type { BatterItem } from '@/lib/batterPage';

interface Props {
  heading: string;
  blurb: string;
  path: string;
  items: BatterItem[];
  faq: Array<{ question: string; answer: string }>;
  orderHref: string;
  orderLabel: string;
  /** extra JSON-LD blocks (e.g. the organization) */
  extraLd?: unknown[];
  /** links to the other category pages, for people and for Google */
  related?: Array<{ name: string; href: string }>;
}

/** A search landing page: heading, live items with prices, short answers, order buttons, plus Product/FAQ/breadcrumb data for Google. */
export default function SeoLanding({ heading, blurb, path, items, faq, orderHref, orderLabel, extraLd = [], related = [] }: Props) {
  const url = `${SITE_URL}${path}`;
  const lds: unknown[] = [
    ...extraLd,
    ...items.map((it) => ({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: it.name,
      ...(it.description ? { description: it.description } : {}),
      ...(it.image ? { image: it.image } : {}),
      brand: { '@type': 'Brand', name: SITE_NAME },
      offers: {
        '@type': 'Offer',
        price: it.price.toFixed(2),
        priceCurrency: 'USD',
        availability: it.soldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
        url,
        areaServed: 'Greater Seattle area, WA',
      },
    })),
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Menu', item: `${SITE_URL}/menu` },
        { '@type': 'ListItem', position: 2, name: heading, item: url },
      ],
    },
  ];

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {lds.map((ld, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
      ))}
      <Box component="main" sx={{ flex: 1 }}>
        <Container maxWidth="md" sx={{ py: { xs: 4, md: 7 }, px: { xs: 2, sm: 3 } }}>
          <Typography variant="h1" sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, fontWeight: 700, lineHeight: 1.2, mb: 1.5 }}>
            {heading}
          </Typography>
          {blurb && (
            <Typography sx={{ color: 'text.secondary', fontSize: { xs: '1rem', md: '1.125rem' }, mb: 3, maxWidth: 620 }}>{blurb}</Typography>
          )}
          <Button href={orderHref} variant="contained" size="large" sx={{ borderRadius: 999, px: 4, mb: { xs: 4, md: 5 } }}>
            {orderLabel}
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
                      <Typography component="h2" sx={{ fontWeight: 600, fontSize: '1.05rem', minWidth: 0, overflowWrap: 'anywhere' }}>
                        {it.name}
                      </Typography>
                      <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{it.soldOut ? 'Out of stock' : `$${it.price.toFixed(2)}`}</Typography>
                    </Box>
                    {it.description && <Typography sx={{ color: 'text.secondary', fontSize: '0.9rem', mt: 0.75 }}>{it.description}</Typography>}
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

          {related.length > 0 && (
            <Box component="nav" aria-label="More from the menu" sx={{ mt: { xs: 5, md: 6 }, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {related.map((r) => (
                <Button key={r.href} href={r.href} size="small" variant="text" sx={{ borderRadius: 999, textTransform: 'none', color: 'text.secondary' }}>
                  {r.name}
                </Button>
              ))}
            </Box>
          )}
        </Container>
      </Box>
      <Footer />
    </Box>
  );
}
