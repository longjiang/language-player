import {
  PLATFORM_LINKS,
  PROMO_SRC_VALUES,
  type PlatformLinkId,
  type PromoSrc,
} from '@langplayer/shared';

/**
 * `/get-apps?src=` — the read side of the campaign tag (SPEC-133 §9.4).
 *
 * A promo link carries `?src=<surface>`. `/get-apps` validates it against the
 * shared list (a typo must not produce an unattributable click) and forwards it
 * to the only two stores that accept a campaign parameter: the App Store
 * (`ct` + `mt=8`) and Google Play (`referrer`). The Chrome Web Store ignores
 * query parameters, so an extension install is attributed through the
 * registration survey's `chrome_web_store` option instead.
 */
export function parsePromoSrc(value: string | null | undefined): PromoSrc | null {
  if (!value) return null;
  return (PROMO_SRC_VALUES as readonly string[]).includes(value) ? (value as PromoSrc) : null;
}

function withParams(url: string, params: Record<string, string>): string {
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(params)) {
    parsed.searchParams.set(key, value);
  }
  return parsed.toString();
}

/** The store URL for a platform, carrying the campaign where the store reads one. */
export function storeUrlWithCampaign(id: PlatformLinkId, src: PromoSrc | null): string {
  if (!src) return PLATFORM_LINKS[id];
  if (id === 'ios') return withParams(PLATFORM_LINKS.ios, { ct: src, mt: '8' });
  if (id === 'android') return withParams(PLATFORM_LINKS.android, { referrer: src });
  return PLATFORM_LINKS[id];
}
