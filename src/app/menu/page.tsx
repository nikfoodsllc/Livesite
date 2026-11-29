import type { Metadata } from 'next';
import { Box, Button, Container, Typography } from '@mui/material';
import Footer from '@/components/layout/Footer';
import { loadMenu } from '@/lib/server/menu/loadMenu';
import { SITE_NAME } from '@/lib/seo';
import { BATTER_PAGE, buildCategoryPages } from '@/lib/categoryPages';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `Indian Food Menu, Delivered in Seattle | ${SITE_NAME}` },
  description: 'Browse the NikFoods menu by category: Indian sweets, street food, batters, pickles and more, delivered across the greater Seattle area.',
  alternates: { canonical: '/menu' },
};

/** Every category page in one list (the way Google and people find them). */
export default async function MenuIndexPage() {
  const pages = buildCategoryPages(await loadMenu('menu index'));
  const links = [
    { name: BATTER_PAGE.name, href: BATTER_PAGE.path },
    ...pages.map((p) => ({ name: p.name, href: `/menu/${p.slug}` })),
  ];
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Box component="main" sx={{ flex: 1 }}>
        <Container maxWidth="md" sx={{ py: { xs: 4, md: 7 }, px: { xs: 2, sm: 3 } }}>
          <Typography variant="h1" sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, fontWeight: 700, lineHeight: 1.2, mb: 3 }}>
            Our menu
          </Typography>
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
            {links.map((l) => (
              <Box component="li" key={l.href}>
                <Button
                  href={l.href}
                  fullWidth
                  variant="outlined"
                  sx={{ justifyContent: 'flex-start', borderRadius: 3, py: 1.5, px: 2, textTransform: 'none', fontSize: '1rem', color: 'text.primary', borderColor: 'divider' }}
                >
                  {l.name}
                </Button>
              </Box>
            ))}
          </Box>
          <Button href="/" variant="contained" size="large" sx={{ borderRadius: 999, px: 4, mt: 4 }}>
            Order now
          </Button>
        </Container>
      </Box>
      <Footer />
    </Box>
  );
}
