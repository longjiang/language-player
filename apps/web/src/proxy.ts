import { NextResponse, type NextRequest } from 'next/server';
import { SUPPORTED_L1S, SUPPORTED_L2S } from '@langplayer/shared';
import {
  classicRouteAction,
  V2_ORIGIN,
  v2RedirectPath,
  type LanguagePair,
} from '@/lib/classic-route-redirect';
import { isStaticFileRequest } from '@/lib/static-file-path';
import { sampleEdgeRequest } from '@/lib/edge-sample';
import { launchHomepageEnabled, LANDING_LOCALE_COOKIE, LANDING_LOCALE_HEADER } from '@/lib/launch-homepage-enabled';

const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/password-reset'];
const GUEST_NAV_LIMIT = 3;
const AUTH_REQUIRED_SEGMENTS = ['saved-words', 'saved-source', 'review', 'settings', 'go-pro', 'watch-history', 'tokenizer'];
/** Query param used by the header logo to request the public landing page
 *  while authenticated (e.g. from the explore page). */
const LANDING_QUERY = 'landing';

/** Locales removed by SPEC-063/ADR-0033, mapped to their fallback UI locale. */
const DEPRECATED_L1_FALLBACK: Record<string, string> = {
  af: 'en', ca: 'en', el: 'en', fi: 'en', ga: 'en',
  hi: 'en', hr: 'en', hu: 'en', no: 'en', ro: 'en',
  sr: 'en', sv: 'en', sw: 'en',
};

/** Pages that don't count toward the guest navigation limit (content consumption). */
const GUEST_NAV_FREE_SEGMENTS = ['watch', 'explore', 'search', 'dictionary', 'live-tv', 'tv-shows', 'reader', 'web-reader', 'epub', 'channel', 'docs'];

/** Parse Accept-Language header and return the best matching supported L1 code, or null. */
function detectLocale(request: NextRequest): string | null {
  const header = request.headers.get('accept-language');
  if (!header) return null;
  // Parse "zh-CN,zh;q=0.9,en;q=0.8" → [{ code: 'zh-CN', q: 1 }, { code: 'zh', q: 0.9 }, ...]
  const locales = header.split(',').map(part => {
    const trimmed = part.trim();
    const [rawCode = '', qVal] = trimmed.split(';q=');
    return { code: (rawCode ?? '').trim(), q: qVal ? parseFloat(qVal) : 1 };
  }).filter(l => l.code.length > 0).sort((a, b) => b.q - a.q);

  for (const { code } of locales) {
    // Try exact match first (e.g., zh-Hans)
    if (SUPPORTED_L1S.includes(code as any)) return code;
    // Try primary language (e.g., zh from zh-CN)
    const primary = code.split('-')[0]!;
    if (SUPPORTED_L1S.includes(primary as any)) return primary;
  }
  return null;
}

export default function proxy(req: NextRequest) {
  const response = routeRequest(req);
  sampleEdgeRequest(req, response);
  return response;
}

function routeRequest(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Legacy iOS Capacitor wrapper: Netlify proxies every request carrying
  // lp_legacy to v2.languageplayer.io (see netlify.toml). Edge functions run
  // before redirect rules, so pass through instead of letting this
  // middleware's Classic-route redirects short-circuit the CDN proxy.
  if (req.cookies.get('lp_legacy')?.value) {
    return NextResponse.next();
  }

  // Allow static files, auth API, public API routes, and OG image.
  // `isStaticFileRequest` is what keeps a file in `public/` from being read as
  // an `[l1]/[l2]` pair further down — see `lib/static-file-path.ts`.
  if (
    isStaticFileRequest(pathname) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/affiliate') ||
    pathname.startsWith('/api/videos') ||
    pathname.startsWith('/api/channels') ||
    // Same-origin relay for third-party media (ADR-0046): thumbnails and
    // Wiktionary audio, addressed by an allowlisted absolute URL, not by a
    // language pair. Without this the request would be read as `[l1]/[l2]` and
    // rewritten to /_not-found.
    pathname.startsWith('/api/asset-proxy') ||
    // Same-origin rare-Han font subset proxy (SPEC-104).
    pathname.startsWith('/api/glyph-font') ||
    pathname.startsWith('/og') ||
    pathname.startsWith('/favicon')
  ) {
    // Set NEXT_LOCALE so i18n works on these pages
    const l1Cookie = req.cookies.get('l1');
    const response = NextResponse.next();
    if (l1Cookie?.value && DEPRECATED_L1_FALLBACK[l1Cookie.value]) {
      response.cookies.set('l1', 'en', { path: '/', maxAge: 365 * 24 * 60 * 60 });
      response.cookies.set('NEXT_LOCALE', 'en', { path: '/', maxAge: 365 * 24 * 60 * 60 });
    } else if (l1Cookie?.value && SUPPORTED_L1S.includes(l1Cookie.value as any)) {
      response.cookies.set('NEXT_LOCALE', l1Cookie.value, { path: '/', maxAge: 365 * 24 * 60 * 60 });
    } else {
      const detected = detectLocale(req);
      if (detected) {
        response.cookies.set('NEXT_LOCALE', detected, { path: '/', maxAge: 365 * 24 * 60 * 60 });
      }
    }
    return response;
  }

  // Classic route adapter (SPEC-071): pass web routes, remap renamed routes,
  // and redirect Classic-only routes to v2. Runs before auth/cookie logic so
  // legacy paths never render the web 404.
  if (req.method === 'GET' || req.method === 'HEAD') {
    const normalizedPath = pathname.replace(/\/+$/, '') || '/';
    const l1Cookie = req.cookies.get('l1')?.value;
    const l2Cookie = req.cookies.get('l2')?.value;
    const pair: LanguagePair =
      l1Cookie &&
      l2Cookie &&
      SUPPORTED_L1S.includes(l1Cookie as any) &&
      SUPPORTED_L2S.includes(l2Cookie as any)
        ? { l1: l1Cookie, l2: l2Cookie }
        : { l1: 'en', l2: 'zh' };
    const action = classicRouteAction(
      normalizedPath,
      pair,
      req.nextUrl.searchParams,
    );

    if (action.kind === 'alias') {
      const target = new URL(action.path, req.url);
      for (const [key, value] of req.nextUrl.searchParams) {
        if (action.dropSearchParams.includes(key)) continue;
        if (!target.searchParams.has(key)) {
          target.searchParams.append(key, value);
        }
      }
      return NextResponse.redirect(target, 308);
    }

    if (action.kind === 'v2') {
      return NextResponse.redirect(
        new URL(v2RedirectPath(pathname) + req.nextUrl.search, V2_ORIGIN),
        307,
      );
    }
  }

  // Check auth via session cookie (NextAuth sets this)
  const sessionCookie = req.cookies.get('authjs.session-token') ?? req.cookies.get('__Secure-authjs.session-token');
  const isAuthenticated = !!sessionCookie?.value;

  const segments = pathname.split('/').filter(Boolean);
  const l1 = segments[0];
  const l2 = segments[1];

  const isConfirmPage = pathname === '/auth/confirm' || pathname.startsWith('/auth/confirm/');
  const isVerifiedPage = pathname === '/auth/verified';
  const isAuthPage = AUTH_PATHS.some((p) => pathname.startsWith(p));
  const isPublic =
    isAuthPage ||
    isConfirmPage ||
    isVerifiedPage ||
    pathname === '/language-select' ||
    pathname === '/support' ||
    pathname === '/docs' ||
    pathname.startsWith('/docs/');

  // 1. Redirect authenticated users away from auth pages. The confirm page is
  // excluded so a verification link can run even in an existing session and
  // replace it with the confirmed account.
  if (isAuthenticated && isAuthPage) {
    const l1Cookie = req.cookies.get('l1');
    const l2Cookie = req.cookies.get('l2');
    if (l1Cookie?.value && l2Cookie?.value) {
      return NextResponse.redirect(new URL(`/${l1Cookie.value}/${l2Cookie.value}`, req.url));
    }
    return NextResponse.redirect(new URL('/language-select', req.url));
  }

  // 2. On public/auth pages, set NEXT_LOCALE from existing l1 cookie, or detect from browser
  if (isPublic || pathname === '/') {
    // Redirect authenticated users from root directly into the app
    // Exception: the header logo links to `/?landing=1` when the user is
    // already on Explore, so that navigation shows the landing page instead.
    if (
      pathname === '/' &&
      isAuthenticated &&
      req.nextUrl.searchParams.get(LANDING_QUERY) !== '1'
    ) {
      const l1Cookie = req.cookies.get('l1');
      const l2Cookie = req.cookies.get('l2');
      if (l1Cookie?.value && l2Cookie?.value) {
        return NextResponse.redirect(new URL(`/${l1Cookie.value}/${l2Cookie.value}`, req.url));
      }
      return NextResponse.redirect(new URL('/language-select', req.url));
    }

    const l1Cookie = req.cookies.get('l1');
    // SPEC-159: other public/static requests can overwrite NEXT_LOCALE.
    // Resolve a deliberate landing preference on this request only, without
    // changing learning pair precedence or routing on any other page.
    const landingLocale = req.cookies.get(LANDING_LOCALE_COOKIE)?.value;
    const preserveLandingLocale = launchHomepageEnabled && pathname === '/' &&
      SUPPORTED_L1S.includes(landingLocale as (typeof SUPPORTED_L1S)[number]);
    const requestHeaders = preserveLandingLocale || req.headers.has(LANDING_LOCALE_HEADER)
      ? new Headers(req.headers)
      : null;
    if (requestHeaders) {
      requestHeaders.delete(LANDING_LOCALE_HEADER);
      if (preserveLandingLocale && landingLocale) requestHeaders.set(LANDING_LOCALE_HEADER, landingLocale);
    }
    const response = requestHeaders
      ? NextResponse.next({ request: { headers: requestHeaders } })
      : NextResponse.next();
    if (l1Cookie?.value && DEPRECATED_L1_FALLBACK[l1Cookie.value]) {
      response.cookies.set('l1', 'en', { path: '/', maxAge: 365 * 24 * 60 * 60 });
      if (!preserveLandingLocale) response.cookies.set('NEXT_LOCALE', 'en', { path: '/', maxAge: 365 * 24 * 60 * 60 });
    } else if (preserveLandingLocale) {
      return response;
    } else if (l1Cookie?.value && SUPPORTED_L1S.includes(l1Cookie.value as any)) {
      response.cookies.set('NEXT_LOCALE', l1Cookie.value, { path: '/', maxAge: 365 * 24 * 60 * 60 });
    } else {
      // No L1 cookie yet — detect from browser Accept-Language
      const detected = detectLocale(req);
      if (detected) {
        response.cookies.set('NEXT_LOCALE', detected, { path: '/', maxAge: 365 * 24 * 60 * 60 });
      }
    }
    return response;
  }

  // 3. App pages under /[l1]/[l2] — allow guest access with nav limit
  if (l1 && l2 && DEPRECATED_L1_FALLBACK[l1] && SUPPORTED_L2S.includes(l2 as any)) {
    const fallback = DEPRECATED_L1_FALLBACK[l1]!;
    const rest = pathname.slice(`/${l1}`.length);
    const url = new URL(`${fallback}${rest}${req.nextUrl.search}`, req.url);
    const response = NextResponse.redirect(url, 308);
    response.cookies.set('l1', fallback, { path: '/', maxAge: 365 * 24 * 60 * 60 });
    response.cookies.set('l2', l2, { path: '/', maxAge: 365 * 24 * 60 * 60 });
    response.cookies.set('NEXT_LOCALE', fallback, { path: '/', maxAge: 365 * 24 * 60 * 60 });
    return response;
  }

  if (l1 && l2 && SUPPORTED_L1S.includes(l1 as any) && SUPPORTED_L2S.includes(l2 as any)) {
    // Deliberately no cookies on app pages. `l1`, `l2` and `NEXT_LOCALE` are
    // written by LanguagePairCookies after hydration and the pair is read from
    // the URL, so nothing needs them during a render. A `Set-Cookie` on the
    // response stops the CDN storing it, which is the whole point of this
    // subtree being static (SPEC-108 Phase 2 step 7).
    //
    // The guest navigation counter below is the one remaining exception: it is
    // per-visitor state the server must enforce, so guest views of the few
    // counted pages stay uncached. That is acceptable — they are the cold ones.
    //
    // A stale `guest-nav-count` is no longer cleared on sign-in; it is only read
    // for guests, and an authenticated visitor never reaches the guest branch.
    const response = NextResponse.next();

    if (isAuthenticated) {
      return response;
    }

    // Guest: gate auth-required features immediately
    if (segments.length >= 3 && AUTH_REQUIRED_SEGMENTS.includes(segments[2]!)) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('callbackUrl', segments[2]==='saved-source'?pathname+req.nextUrl.search:pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Guest nav tracking: after N page views, soft-gate to login
    // Content consumption pages (watch, explore, search, etc.) don't count
    const isNavFree = segments.length >= 3 && GUEST_NAV_FREE_SEGMENTS.includes(segments[2]!);
    const navCount = isNavFree
      ? parseInt(req.cookies.get('guest-nav-count')?.value || '0', 10)
      : parseInt(req.cookies.get('guest-nav-count')?.value || '0', 10) + 1;

    if (!isNavFree) {
      response.cookies.set('guest-nav-count', String(navCount), {
        path: '/', maxAge: 60 * 60 * 24, httpOnly: false,
      });
    }

    if (navCount > GUEST_NAV_LIMIT) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('callbackUrl', pathname);
      const redirect = NextResponse.redirect(loginUrl);
      redirect.cookies.set('guest-nav-count', String(navCount), { path: '/', maxAge: 60 * 60 * 24, httpOnly: false });
      return redirect;
    }

    return response;
  }

  // 4. Invalid L1/L2
  if (l1 && l2) {
    if (!SUPPORTED_L1S.includes(l1 as any) || !SUPPORTED_L2S.includes(l2 as any)) {
      return NextResponse.rewrite(new URL('/_not-found', req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  // `/api/*` and `/og` are excluded because every branch below that handles them
  // only forwards the request (it stamps NEXT_LOCALE, which no API response
  // reads). Leaving them in the matcher bought one edge invocation per API call
  // for no behaviour (SPEC-108 Phase 1). `/api/asset-proxy` and `/api/glyph-font`
  // no longer reach Next at all — they are CDN rewrites in netlify.toml.
  // SPEC-144: public assets never need locale cookies. Match only reserved
  // directory boundaries and known filenames, leaving dotted page slugs alone.
  // Next requires a literal here. static-file-path.test.ts checks public/ for drift.
  matcher: [
    '/((?!api/|og(?:/|$)|_next/static|_next/image|(?:img|fonts|mock-apps|[.]well-known)/|(?:favicon[.]ico|favicon-(?:16|32|48|96|128|152|180|192|512)[.]png|apple-touch-icon[.]png|travel[.]png|avatars/ai-avatars[.]jpg)$).*)',
  ],
};
