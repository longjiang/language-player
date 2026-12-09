import { getRequestConfig } from 'next-intl/server';
import { SUPPORTED_L1S } from '@langplayer/shared';
import { deepMerge } from '@langplayer/utils';

type Messages = Record<string, unknown>;

/** Global fallback used when no request-specific time zone is available. */
const DEFAULT_TIME_ZONE = 'America/Vancouver';

const IS_DEV = process.env.NODE_ENV === 'development';

/**
 * Dev-only locale reads, keyed by the file's mtime.
 *
 * `packages/shared/locales/` lives **outside** `apps/web`, so the dev bundler
 * does not watch it: after `sync-translations.mjs csv-to-json`, the dynamic
 * `import()` below keeps serving the module it cached at startup and every new
 * key renders as its raw id until the dev server is restarted. Reading the JSON
 * from disk in development makes regeneration visible on the next request, and
 * the mtime check keeps it to one read per change instead of one per request.
 *
 * Production still uses the bundled imports: they are what the server functions
 * and the edge copy actually contain, and they cost nothing at request time.
 */
const devLocaleCache = new Map<string, { mtimeMs: number; data: Messages }>();

async function loadDevLocale(file: string): Promise<Messages> {
  const { readFileSync, statSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const path = resolve(process.cwd(), '../../packages/shared/locales', file);

  try {
    const { mtimeMs } = statSync(path);
    const cached = devLocaleCache.get(file);
    if (cached && cached.mtimeMs === mtimeMs) return cached.data;

    const data = JSON.parse(readFileSync(path, 'utf8')) as Messages;
    devLocaleCache.set(file, { mtimeMs, data });
    return data;
  } catch {
    // Fall back to the bundled copy below — the file should always exist, and
    // a dev-only read failure must not take the whole app down.
    return {};
  }
}

async function loadMessages(file: string): Promise<Messages> {
  if (IS_DEV) {
    const fromDisk = await loadDevLocale(file);
    if (Object.keys(fromDisk).length > 0) return fromDisk;
  }
  return (await import(`../../../packages/shared/locales/${file}`)).default as Messages;
}

/**
 * The locale comes from the URL, never from the request.
 *
 * `/[l1]/[l2]/...` already carries the UI language in its first segment, and
 * the layouts owning that segment call `setRequestLocale(l1)` before asking for
 * messages. Reading it here from `headers()`/`cookies()` instead is what made
 * every route a request-time render — one `cookies()` call anywhere in the tree
 * opts the whole subtree out of prerendering, with a green build and no warning
 * (measured: SPEC-108 Q1). Removing it is what lets the app shell be cached at
 * the edge (SPEC-108 Phase 2).
 *
 * Public routes (landing, auth, docs) have no language segment; their layout
 * reads `NEXT_LOCALE` and calls `setRequestLocale()` itself, so they stay
 * dynamic — correctly, because the landing page varies by `Accept-Language`.
 *
 * The time zone is a constant for the same reason: Netlify sets neither
 * `x-vercel-ip-timezone` nor `x-timezone`, so the header read always fell
 * through to this value anyway.
 */
export default getRequestConfig(async ({ requestLocale }): Promise<any> => {
  const requested = await requestLocale;
  const locale = requested && SUPPORTED_L1S.includes(requested as any) ? requested : 'en';

  // Load from shared packages/shared/locales/ directory
  const enMessages = await loadMessages('en.json');
  if (locale === 'en') {
    return { locale, timeZone: DEFAULT_TIME_ZONE, messages: enMessages };
  }

  const localeMessages = await loadMessages(`${locale}.json`);
  return { locale, timeZone: DEFAULT_TIME_ZONE, messages: deepMerge(enMessages, localeMessages) };
});
