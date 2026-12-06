const os = require('node:os');
const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin('./src/i18n.ts');

/**
 * Hostnames allowed to load dev-only assets and open the HMR socket from
 * `next dev`. Only the `Origin` header's **hostname** is matched (scheme, port
 * and path are ignored — see `block-cross-site-dev.js` in the installed Next),
 * so entries are bare hosts.
 *
 * Computed at config load instead of hardcoded: this default used to list one
 * fixed address, and when DHCP moved this Mac from `192.168.1.130` to
 * `192.168.1.70` every other device (iPad) silently lost its chunks and HMR
 * with "Blocked cross-origin request…" — a failure that looks like a broken
 * bundle, not a config problem. Auto-detecting the machine's current LAN
 * addresses keeps working across network changes; `ALLOWED_DEV_ORIGINS`
 * (comma-separated) adds anything else (a tunnel host, `*.local` name).
 *
 * Inert in production: `allowedDevOrigins` is read by the dev server only, so
 * a production `next build` / `next start` cannot serve dev resources at all.
 */
function devOrigins() {
  const hosts = new Set();
  for (const raw of (process.env.ALLOWED_DEV_ORIGINS ?? '').split(',')) {
    const host = raw.trim();
    if (host) hosts.add(host);
  }
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      const isV4 = address.family === 'IPv4' || address.family === 4;
      if (isV4 && !address.internal) hosts.add(address.address);
    }
  }
  return [...hosts];
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Dev-only; see devOrigins() above.
  allowedDevOrigins: devOrigins(),
  // When BUILD_CHECK=1, output to a separate directory so the build
  // doesn't corrupt the dev server's .next/ cache.  This lets you run
  // `npm run build:check -w apps/web` to verify the build while `next dev`
  // is running without conflicts.
  distDir: process.env.BUILD_CHECK === '1' ? '.next-check' : '.next',
  // Workspace packages whose **source** Next compiles for this app. All four export
  // `./src/index.ts` (there is no build step and no `dist/`), so each one has to be
  // listed or Next treats it as prebuilt dependency code and never watches it.
  // `@langplayer/textbooks` was the one missing, and the symptom was subtle: editing
  // a lesson file — the textbook's content — changed nothing in the running dev
  // server until it was restarted, which reads exactly like a caching bug in the
  // browser or a mistake in the content. Its sibling packages reloaded, because they
  // were on the list.
  transpilePackages: [
    '@langplayer/shared',
    '@langplayer/api-client',
    '@langplayer/utils',
    '@langplayer/textbooks',
  ],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'i.ytimg.com' },
      { protocol: 'https', hostname: 'img.youtube.com' },
      { protocol: 'https', hostname: 'languageplayer.io' },
      { protocol: 'https', hostname: 'beta.languageplayer.io' },
    ],
  },
  async rewrites() {
    return [
      {
        source: '/api/python/:path*',
        destination: 'http://localhost:5001/:path*',
      },
    ];
  },
};

module.exports = withNextIntl(nextConfig);
