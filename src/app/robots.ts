import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';
import { isTestSite } from '@/lib/siteUrl';

export default function robots(): MetadataRoute.Robots {
  // the test site (livesite-dev) and preview builds must never appear in search results
  if (isTestSite()) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    // Private pages (account, cart, checkout, pay, ...) are NOT disallowed here on purpose: they send
    // an X-Robots-Tag noindex header (next.config.ts), and Google can only see that header if it may
    // crawl the page. Blocking them here left already-known URLs listed ("Indexed, though blocked").
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
