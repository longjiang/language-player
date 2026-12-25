const os = require('node:os');
const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin('./src/i18n.ts');

// Match the web app's dev-only hostname allowlist across DHCP changes.
function devOrigins() {
  const hosts = new Set((process.env.ALLOWED_DEV_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean));
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if ((address.family === 'IPv4' || address.family === 4) && !address.internal) hosts.add(address.address);
    }
  }
  return [...hosts];
}

const localBackend = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:5001';
const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(localBackend);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: devOrigins(),
  async rewrites() {
    if (process.env.NODE_ENV !== 'development' || !loopback) return [];
    // Only existing admin browser endpoints. Flask still verifies tokens/roles.
    return ['admin/:path*', 'affiliate/:path*', 'channels/:path*', 'tv-shows/:path*', 'talks/:path*', 'videos/count', 'auth/refresh'].map(path => ({
      source: '/api/python/' + path,
      destination: localBackend.replace(/\/$/, '') + '/' + path,
    }));
  },
  // When BUILD_CHECK=1, output to a separate directory so the build doesn't
  // corrupt a running dev server (same convention as apps/web).
  distDir: process.env.BUILD_CHECK === '1' ? '.next-check' : '.next',
  transpilePackages: ['@langplayer/shared', '@langplayer/utils'],
};

module.exports = withNextIntl(nextConfig);
