/**
 * The public sale, served by `GET /coupons/featured` (SPEC-112, ADR-0054) —
 * extension port of `apps/web/src/hooks/use-featured-coupon.ts`.
 *
 * A sale is a featured coupon: the server decides whether one is on and what
 * checkout charges, using the same arithmetic as the web checkout. The
 * extension is a legitimate sale consumer because its Upgrade CTA opens the
 * web Go Pro page (SPEC-134 §1.1 part 4), so the sale line inside the Pro
 * banner must match the web one.
 *
 * The request goes through `apiFetch` → the background `bgFetch` relay, the
 * extension's only safe way to reach Flask from a content script / side panel.
 * The response type and the two formatters come from `@langplayer/utils`
 * (SPEC-134 §7) so web and the extension render an identical sale line.
 */

import { useEffect, useState } from 'react';
import { couponTitle, formatCouponDate, type FeaturedCoupon } from '@langplayer/utils';
import { API_BASE } from './api-config';
import { apiFetch } from './api-fetch';
import { log, logwarn } from './i18n';

export type { FeaturedCoupon };
export { couponTitle, formatCouponDate };

/** Matches the endpoint's 60s cache, so a campaign start/end is picked up
 *  within a minute without a reload. */
const RECHECK_MS = 60_000;

/** Shared response cache. The banner can mount on several surfaces at once
 *  (transcript, dictionary card, line explanation); the endpoint is public and
 *  cached for 60s, so they should not each issue a request. */
const CACHE_MS = 55_000;

let cached: { at: number; coupon: FeaturedCoupon | null } | null = null;
let inflight: Promise<FeaturedCoupon | null> | null = null;

function fetchFeaturedCoupon(): Promise<FeaturedCoupon | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.coupon);

  inflight ??= apiFetch(`${API_BASE}/coupons/featured`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { coupon?: FeaturedCoupon | null };
      return data?.coupon ?? null;
    })
    .then((coupon) => {
      log('featured coupon loaded:', coupon?.code ?? null);
      cached = { at: Date.now(), coupon };
      return coupon;
    })
    .catch((err) => {
      // Do not cache a failure: the next mount should retry, but the current
      // render must not advertise a campaign that may have ended.
      logwarn('featured coupon fetch failed:', err); // non-info-level: request failure — stack trace needed
      return null;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function useFeaturedCoupon(): { coupon: FeaturedCoupon | null; loaded: boolean } {
  const [coupon, setCoupon] = useState<FeaturedCoupon | null>(cached?.coupon ?? null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = () => {
      fetchFeaturedCoupon().then((next) => {
        if (cancelled) return;
        setCoupon(next);
        setLoaded(true);
      });
    };

    load();
    const id = setInterval(load, RECHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return { coupon, loaded };
}
