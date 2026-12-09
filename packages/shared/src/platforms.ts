/**
 * Cross-surface promotion data — one source of truth for the store links, the
 * promo ids and the dismissal keys (SPEC-133).
 *
 * Data and pure functions only: no React, no platform imports (ADR-0003). Web,
 * mobile and the Chrome extension all import this so a store URL or a promo id
 * is edited once.
 */

/**
 * The site origin. Absolute `/get-apps` URLs are joined onto this, never onto
 * `GET_APPS_URL` (which already ends in `/get-apps`) — joining the path onto the
 * path produced `/get-apps/get-apps` for the whole of 2026-12-08.
 */
export const SITE_ORIGIN = 'https://languageplayer.io';

/**
 * Where each surface can be installed or opened. Web is the site itself; the
 * other three are store listings whose ids must not be duplicated in app code
 * (SPEC-133 §9.2).
 */
export const PLATFORM_LINKS = {
  web: SITE_ORIGIN,
  ios: 'https://apps.apple.com/us/app/language-player-3/id6520385296',
  android: 'https://play.google.com/store/apps/details?id=ca.zerotohero.go',
  chrome:
    'https://chromewebstore.google.com/detail/language-player/cbkhenammkocfidciagbbibkleoenbej',
} as const;

export type PlatformLinkId = keyof typeof PLATFORM_LINKS;

/** The page that explains the surfaces and hosts every install/open action. */
export const GET_APPS_URL = `${SITE_ORIGIN}/get-apps`;

/** Authored anchors on the `/get-apps` page (SPEC-133 §9.1). */
export const GET_APPS_ANCHORS = {
  web: 'web',
  mobile: 'mobile',
  ios: 'ios',
  android: 'android',
  extension: 'extension',
} as const;

export type GetAppsAnchor = (typeof GET_APPS_ANCHORS)[keyof typeof GET_APPS_ANCHORS];

/** `GET_APPS_URL` with a section anchor. */
export function getAppsUrl(anchor?: GetAppsAnchor): string {
  return anchor ? `${GET_APPS_URL}#${anchor}` : GET_APPS_URL;
}

/**
 * Scope of a promo dismissal. `browser` is shared by the web app and the
 * extension (both mean "I am at a computer"); `mobile` is the native apps,
 * which advertise different things (SPEC-133 §9.5).
 */
export type PromoScope = 'browser' | 'mobile';

/**
 * Every dismissible promo, with the scope it is dismissed in. The id is stored
 * in the synced settings blob, so **changing an id revives the promo for
 * everyone who dismissed it** — treat these strings as permanent.
 */
export const PROMO_IDS = {
  /** A3 — the web QR / "take these on your phone" card. */
  webTakeOnPhone: { id: 'web-take-on-phone', scope: 'browser' },
  /** A4 — the reader/EPUB "read on your phone" card. */
  webReadOnPhone: { id: 'web-read-on-phone', scope: 'browser' },
  /** A5 — the watch-page "get these subtitles on youtube.com" card. */
  webYoutubeExtension: { id: 'web-youtube-extension', scope: 'browser' },
  /** A6 — the Explore "learn from the shows you already watch" card. */
  webStreamingExtension: { id: 'web-streaming-extension', scope: 'browser' },
  /** A7 — the Web Reader's "popup dictionary on any browser tab" banner. */
  webReaderExtension: { id: 'web-reader-extension', scope: 'browser' },
  /** B2 — the mobile "send this to your computer" line. */
  mobileSendToComputer: { id: 'mobile-send-to-computer', scope: 'mobile' },
  /** C2 — the extension "review your saved words" banner under Save. */
  extensionReviewBanner: { id: 'extension-review-banner', scope: 'browser' },
} as const;

export type PromoId = (typeof PROMO_IDS)[keyof typeof PROMO_IDS]['id'];

/** Map of `<scope>:<promoId>` → ISO dismissal time (SettingsV2.promoDismissals). */
export type PromoDismissals = Record<string, string>;

/** Key used inside `SettingsV2.promoDismissals`. */
export function promoDismissalKey(scope: PromoScope, id: string): string {
  return `${scope}:${id}`;
}

/** Has this promo been dismissed for this scope? */
export function isPromoDismissed(
  dismissals: PromoDismissals | null | undefined,
  promo: { id: string; scope: PromoScope },
): boolean {
  if (!dismissals) return false;
  return Boolean(dismissals[promoDismissalKey(promo.scope, promo.id)]);
}

/**
 * Return a new dismissals map with `promo` dismissed. Pure: callers persist the
 * result through their settings store. Never mutates the input.
 */
export function withPromoDismissed(
  dismissals: PromoDismissals | null | undefined,
  promo: { id: string; scope: PromoScope },
  at: Date = new Date(),
): PromoDismissals {
  return {
    ...(dismissals ?? {}),
    [promoDismissalKey(promo.scope, promo.id)]: at.toISOString(),
  };
}

/**
 * Campaign values appended as `?src=` to promo links (SPEC-133 §9.4). One list
 * so a typo cannot silently produce unattributable traffic; P3 wires the read
 * side.
 */
export const PROMO_SRC_VALUES = [
  'web-about',
  'web-qr',
  'web-take-on-phone',
  'web-bookshelf',
  'web-reader-card',
  'web-watch-extension',
  'web-explore-streaming',
  'mobile-about',
  'mobile-review-footer',
  'ext-popup',
  'ext-review-banner',
] as const;

export type PromoSrc = (typeof PROMO_SRC_VALUES)[number];

/**
 * `GET_APPS_URL` with a `src` campaign parameter and an optional anchor — absolute,
 * for links that leave the app (mobile, the extension, shared links).
 *
 * Joins `SITE_ORIGIN` and the relative path: appending `getAppsSrcPath()` to
 * `GET_APPS_URL` would produce `/get-apps/get-apps` (SPEC-133 §9.4).
 */
export function getAppsSrcUrl(src: PromoSrc, anchor?: GetAppsAnchor): string {
  return `${SITE_ORIGIN}${getAppsSrcPath(src, anchor)}`;
}

/**
 * The same destination as a **relative path**, for `next/link` navigation from
 * inside the web app: `/get-apps?src=…#anchor`. Use the absolute URL only where
 * the link leaves the app (mobile, the extension, shared links).
 */
export function getAppsSrcPath(src: PromoSrc, anchor?: GetAppsAnchor): string {
  const hash = anchor ? `#${anchor}` : '';
  return `/get-apps?src=${encodeURIComponent(src)}${hash}`;
}
