/**
 * The one Pro banner every extension upsell surface renders (SPEC-134 §1).
 *
 * Five parts, always in this order:
 *   1. the block explanation — what was reached / what needs Pro (required on
 *      every surface that blocks something)
 *   2. the standard benefits sentence (`upgradeToProBanner`)
 *   3. the `[ Upgrade → ]` CTA to the Language Player web Go Pro page, opened in
 *      a new tab — the extension never collects payment (SPEC-134 §1.7)
 *   4. the sale line, only while a featured coupon is live (SPEC-112; the
 *      extension is a sale consumer because its CTA opens the web checkout)
 *   5. the log-in prompt, only once auth has resolved and the learner is
 *      signed out
 *
 * The extension has no AI Chat gate, so this implements the inline variant
 * only. Pro users never reach it: callers render it behind their own `isPro`
 * check. Surface differences are props (reason, pulse), never new markup.
 */

import React from 'react';
import { couponTitle, formatCouponDate } from '@langplayer/utils';
import { t } from '../i18n';
import { languagePlayerPath } from '../web-links';
import { renderTaggedText } from '../tagged-text';
import { useFeaturedCoupon } from '../use-featured-coupon';

export interface ProBannerProps {
  /** Part 1 — surface-specific block explanation. */
  reason: string;
  isLoggedIn: boolean;
  /** True while the auth/saved-words check is still resolving: withholds the
   *  log-in prompt so it never flashes for a signed-in learner. */
  authLoading?: boolean;
  /** Opens the extension login dialog (the learner may already have Pro). */
  onLogin?: () => void;
  /** Transcript limit: pulse the CTA once playback reaches the last free line. */
  pulse?: boolean;
  /** Language pair for the web Go Pro CTA (and the sale line's locale). */
  l1Code: string;
  l2Code: string;
  className?: string;
}

export function ProBanner({
  reason,
  isLoggedIn,
  authLoading = false,
  onLogin,
  pulse = false,
  l1Code,
  l2Code,
  className = '',
}: ProBannerProps) {
  const { coupon } = useFeaturedCoupon();

  return (
    <div className={`lpv-pro-banner ${className}`.trim()}>
      {/* 1 — what was reached / what needs Pro */}
      <p className="lpv-pro-reason">{reason}</p>
      {/* 2 — the standard benefits sentence, identical on every surface */}
      <p className="lpv-pro-benefits">{t('upgradeToProBanner')}</p>
      {/* 3 — one CTA, platform-appropriate destination */}
      <a
        className={`lpv-pro-cta${pulse ? ' lpv-cta-pulse' : ''}`}
        href={languagePlayerPath(l1Code, l2Code, 'go-pro')}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('upgrade')} →
      </a>
      {/* 4 — the sale, only while a featured coupon is live */}
      {coupon && (
        <div className="lpv-pro-sale">
          <span className="lpv-pro-sale-title">
            {t('saleBanner', [couponTitle(coupon, l1Code), String(coupon.percentOff ?? 0)])}
          </span>
          <span>
            {t('saleUseCode', [coupon.code])} ·{' '}
            {t('saleOfferEnds', [formatCouponDate(coupon.expiresAt, l1Code)])}
          </span>
        </div>
      )}
      {/* 5 — log in (Pro lives on the account, so a signed-out learner may
       *     already be paying): never while auth resolves, never when signed in */}
      {!authLoading && !isLoggedIn && (
        <p className="lpv-pro-login">
          {renderTaggedText(t('aiProFeatureLogin'), {
            login: (chunks) => (
              <button type="button" className="lpv-pro-login-link" onClick={onLogin}>
                {chunks}
              </button>
            ),
          })}
        </p>
      )}
    </div>
  );
}
