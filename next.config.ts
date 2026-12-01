import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  turbopack: {},
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'nikfoodsadmin.vercel.app',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        // iPhone reads this to open the NikFoods app for View my order links (must be JSON, served as is, no redirect)
        source: '/.well-known/apple-app-site-association',
        headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Content-Disposition', value: 'inline' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
      {
        // Android reads this to open the NikFoods app for links to this site (must be JSON, served as is, no redirect).
        // Fingerprints: Play's app-signing key + our upload key for each app.
        source: '/.well-known/assetlinks.json',
        headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
      {
        source: '/.well-known/apple-developer-merchantid-domain-association',
        headers: [
          { key: 'Content-Type', value: 'text/plain; charset=utf-8' },
          { key: 'Content-Disposition', value: 'inline' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
      {
        // customer-only pages stay out of search results (robots.txt asks too; this header is the stronger signal)
        source: '/:path(account|cart|checkout|pay|unsubscribe|sms)/:rest*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,DELETE,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
        ],
      },
    ];
  },
  serverExternalPackages: ['mongodb'],
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        'fs/promises': false,
        url: false,
        path: false,
        crypto: false,
        stream: false,
        util: false,
        zlib: false,
        events: false,
      };
      config.externals = config.externals || [];
      config.externals.push('mongodb');
    }
    return config;
  },
};
export default nextConfig;
