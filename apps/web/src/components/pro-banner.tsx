'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Lock } from 'lucide-react';
import { cn } from '@langplayer/utils';
import { useLanguage } from '@/providers/language-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useT } from '@/hooks/use-t';
import { SaleNotice } from '@/components/sale-notice';

/**
 * The one Pro banner every upsell surface renders (SPEC-134 §1).
 *
 * Five parts, always in this order:
 *   1. the block explanation — what was reached / what needs Pro (required
 *      wherever something is blocked; the profile upsell has no blocked
 *      feature and starts at part 2)
 *   2. the standard benefits sentence (`msg.upgrade_to_pro_banner`)
 *   3. the `[ Upgrade → ]` CTA to `/{l1}/{l2}/go-pro`
 *   4. the sale line, only while a featured coupon is live (SPEC-112)
 *   5. the log-in prompt, only while the learner is signed out
 *
 * Pro users never see it, and it never renders while the subscription check is
 * still resolving (so a Pro learner sees no flash). Behaviour per surface is a
 * prop (reason, detail, variant), never new markup.
 */

export type ProBannerVariant = 'inline' | 'gate' | 'bare';

export interface ProBannerProps {
  /** Part 1 — surface-specific block explanation. Omit on the profile upsell. */
  reason?: string;
  /** Muted detail line under the reason (AI Chat gate description). */
  detail?: string;
  variant?: ProBannerVariant;
  className?: string;
}

/** Shared CTA look: Pro fill with dark on-color text (SPEC-134 §2). */
const CTA_CLASS =
  'inline-flex items-center justify-center gap-1 rounded-md bg-pro px-3 py-1.5 text-sm font-semibold text-pro-foreground shadow-sm transition-colors hover:bg-pro/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

export function ProBanner({
  reason,
  detail,
  variant = 'inline',
  className,
}: ProBannerProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { isPro, loaded } = useSubscriptionContext();
  const { status, data: session } = useSession();

  // Pro users never see a banner; wait for the subscription check so there is
  // no flash for Pro.
  if (!loaded || isPro) return null;

  const goProHref = `/${l1.code}/${l2.code}/go-pro`;
  // Part 5 only when auth has resolved and the learner is signed out — never
  // while it resolves, never for a signed-in learner.
  const signedOut = status !== 'loading' && !session?.user;

  const loginPrompt = signedOut ? (
    <p className="mt-1 text-xs text-muted-foreground">
      {t.rich('msg.ai_pro_feature_login', {
        login: (chunks) => (
          <Link
            href="/login"
            className="font-medium underline underline-offset-2 hover:no-underline"
          >
            {chunks}
          </Link>
        ),
      })}
    </p>
  ) : null;

  if (variant === 'gate') {
    return (
      <div className={cn('flex flex-1 items-center justify-center p-6', className)}>
        <div className="max-w-md rounded-xl border border-pro/40 bg-card p-6 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-pro/15">
            <Lock className="h-5 w-5 text-pro" />
          </span>
          {reason && (
            <h2 className="mt-4 text-lg font-semibold text-foreground">{reason}</h2>
          )}
          {detail && <p className="mt-2 text-sm text-muted-foreground">{detail}</p>}
          <p className="mt-2 text-sm text-muted-foreground">
            {t('msg.upgrade_to_pro_banner')}
          </p>
          <Link href={goProHref} className={cn('mt-4', CTA_CLASS)}>
            {t('action.upgrade')} →
          </Link>
          <SaleNotice className="mt-3" />
          {loginPrompt}
        </div>
      </div>
    );
  }

  if (variant === 'bare') {
    // Profile/account upsell: the same parts inside the existing plan card, no
    // extra border or tint, starting at part 2 (nothing is blocked).
    return (
      <div className={cn('space-y-2', className)}>
        {reason && (
          <p className="text-sm font-medium text-foreground">{reason}</p>
        )}
        <p className="text-sm text-muted-foreground">{t('msg.upgrade_to_pro_banner')}</p>
        <div>
          <Link href={goProHref} className={CTA_CLASS}>
            {t('action.upgrade')} →
          </Link>
        </div>
        <SaleNotice />
        {loginPrompt}
      </div>
    );
  }

  // Inline: full-width card in the content flow, at the limit.
  return (
    <div
      className={cn(
        'rounded-lg border border-pro/40 bg-pro/10 p-3 text-center',
        className,
      )}
    >
      {reason && (
        <p className="text-sm font-medium text-foreground">{reason}</p>
      )}
      <p className={cn('text-sm text-muted-foreground', reason && 'mt-1')}>
        {t('msg.upgrade_to_pro_banner')}
      </p>
      <div className="mt-2">
        <Link href={goProHref} className={CTA_CLASS}>
          {t('action.upgrade')} →
        </Link>
      </div>
      <SaleNotice className="mt-2" />
      {loginPrompt}
    </div>
  );
}
