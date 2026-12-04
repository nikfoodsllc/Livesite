import type { Metadata } from 'next';
import CateringClient from '@/components/catering/CateringClient';
import Footer from '@/components/layout/Footer';
import { loadCateringForm, pacificToday } from '@/lib/server/catering';
import { SITE_URL } from '@/lib/seo';

// the form follows what the team saved in the admin
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Catering',
  description: 'Indian catering for your event in the Seattle area. Pick what you would love to serve and get a custom quote from NikFoods.',
  alternates: { canonical: '/catering' },
  openGraph: { title: 'NikFoods Catering', description: 'Pick what you would love to serve your guests and get a custom quote.', url: `${SITE_URL}/catering`, type: 'website' },
};

export default async function CateringPage() {
  const form = await loadCateringForm();
  return (
    <>
      <CateringClient form={form} today={pacificToday()} />
      <Footer />
    </>
  );
}
