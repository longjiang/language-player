import { SUPPORTED_L1S, SUPPORTED_L2S } from '@langplayer/shared';
import type { Consent } from './analytics-consent';

const SITE_ORIGIN = 'https://languageplayer.io';
const COOKIE_PREFIX = 'lpv3';
const APP_SECTIONS = new Set([
  'about', 'ai-chat', 'channel', 'channels', 'dashboard', 'dictionary', 'epub',
  'explore', 'go-pro', 'grammar', 'image-reader', 'learning-path', 'level-setup',
  'level-test', 'liked-videos', 'live-tv', 'local-media', 'my-channels',
  'playlists', 'profile', 'reader', 'review', 'saved-source', 'saved-words',
  'search', 'settings', 'study-time', 'tasks', 'tokenizer', 'tv-shows',
  'watch', 'watch-history', 'web-reader', 'word-list',
]);
const PUBLIC_SECTIONS = new Set(['docs', 'get-apps', 'language-select', 'support', 'go-pro-success', 'go-pro-error']);
const uiCodes = new Set<string>(SUPPORTED_L1S);
const studyCodes = new Set<string>(SUPPORTED_L2S);

// Never send the actual path, title, query, fragment, referrer, IDs, or any user data.
export function safePage(pathname: string): { page_location: string; page_title: string; page_referrer: string } | null {
  const parts = (pathname.split(/[?#]/, 1)[0] ?? '').split('/').filter(Boolean);
  let section: string | undefined;
  if (parts.length === 0) section = 'home';
  else if (parts.length >= 2 && uiCodes.has(parts[0] ?? '') && studyCodes.has(parts[1] ?? '')) {
    section = parts[2] === undefined ? 'home' : APP_SECTIONS.has(parts[2]) ? parts[2] : undefined;
  } else if (PUBLIC_SECTIONS.has(parts[0] ?? '')) section = parts[0];
  if (!section) return null; // auth callbacks, unknown/debug/administrative routes
  return { page_location: SITE_ORIGIN + '/analytics-view/' + section, page_title: section, page_referrer: SITE_ORIGIN + '/' };
}

export function measurementId(raw: string | undefined, hostname: string, production: boolean): string | null {
  return production && hostname === 'languageplayer.io' && !!raw && /^G-[A-Z0-9]+$/.test(raw) ? raw : null;
}

export function configuredAnalyticsId(): string | null {
  if (typeof window === 'undefined') return null;
  return measurementId(process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID, window.location.hostname, process.env.NODE_ENV === 'production');
}

export function mayMeasure(id: string | null, consent: Consent | null): id is string {
  return !!id && consent?.v === 2 && consent.analytics === true;
}

type Tag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: Tag;
  [key: `ga-disable-${string}`]: boolean | undefined;
};

let activeId: string | null = null;
let lastPage: string | null = null;
let tagStarted = false;

function deleteAnalyticsCookies() {
  // Unique prefix keeps Classic's GA cookies and affiliate attribution untouched.
  for (const entry of document.cookie.split(';')) {
    const name = entry.trim().split('=')[0] ?? '';
    if (!/^lpv3_ga(?:_[A-Za-z0-9]+)?$/.test(name)) continue;
    document.cookie = name + '=; Max-Age=0; Path=/; SameSite=Lax; Secure';
    document.cookie = name + '=; Max-Age=0; Path=/; Domain=languageplayer.io; SameSite=Lax; Secure';
  }
}

const denyAds = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' } as const;

export function syncProductAnalytics(id: string | null, consent: Consent | null, pathname: string) {
  const w = window as unknown as AnalyticsWindow;
  const page = safePage(pathname);
  if (!mayMeasure(id, consent)) {
    if (activeId) {
      w[`ga-disable-${activeId}`] = true;
      w.gtag?.('consent', 'update', { ...denyAds, analytics_storage: 'denied' });
      deleteAnalyticsCookies();
      activeId = null;
      lastPage = null;
    }
    return;
  }
  if (!page) {
    // Disable SDK events while on excluded routes (auth callbacks, private or unknown routes).
    if (activeId) w[`ga-disable-${activeId}`] = true;
    lastPage = null;
    return;
  }
  if (activeId !== id) {
    w[`ga-disable-${id}`] = false;
    if (!tagStarted) {
      w.dataLayer ||= [];
      const layer = w.dataLayer;
      w.gtag = function () {
        // Google tag processes the standard arguments-object queue.
        // eslint-disable-next-line prefer-rest-params
        layer.push(arguments);
      };
      w.gtag('consent', 'default', { ...denyAds, analytics_storage: 'denied' });
      w.gtag('consent', 'update', { ...denyAds, analytics_storage: 'granted' });
      w.gtag('js', new Date());
      w.gtag('set', 'ads_data_redaction', true);
      w.gtag('set', 'url_passthrough', false);
      // All automatic measurements disabled at GA stream as well; keep overrides global.
      w.gtag('set', { ...page, cookie_prefix: COOKIE_PREFIX, cookie_expires: 15552000,
        allow_google_signals: false, allow_ad_personalization_signals: false });
      w.gtag('config', id, { ...page, send_page_view: false, cookie_prefix: COOKIE_PREFIX,
        allow_google_signals: false, allow_ad_personalization_signals: false });
      const tag = document.createElement('script');
      tag.id = 'lp-v3-google-tag';
      tag.async = true;
      tag.referrerPolicy = 'no-referrer';
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
      document.head.appendChild(tag);
      tagStarted = true;
    } else {
      w.gtag?.('consent', 'update', { ...denyAds, analytics_storage: 'granted' });
    }
    activeId = id;
  }
  // Re-enable when leaving an excluded route.
  w[`ga-disable-${id}`] = false;
  if (lastPage === page.page_location) return;
  lastPage = page.page_location;
  w.gtag?.('set', page);
  w.gtag?.('event', 'page_view', { ...page, send_to: id });
}
