const path = require('path');
const { loadEnvConfig } = require('@next/env');

loadEnvConfig(path.resolve(__dirname, '../..'));

const googleMapsBrowserKey =
  [process.env.GOOGLE_MAPS_BROWSER_API_KEY, process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY]
    .map((value) => value?.trim())
    .find(Boolean) || '';

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  output: 'standalone',
  transpilePackages: ['@adhocx/contracts', '@adhocx/ui'],
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_GOOGLE_MAPS_KEY: googleMapsBrowserKey,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow, noarchive, nosnippet',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
