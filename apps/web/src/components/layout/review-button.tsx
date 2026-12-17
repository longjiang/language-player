'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { countDeckStates, effectiveDailyNewLimit } from '@langplayer/utils';
import {
  getReviewIndicatorState,
  NAV_ROUTES,
  type ReviewIndicatorDot,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useSrs } from '@/providers/srs-provider';

const DOT_CLASS: Record<ReviewIndicatorDot, string> = {
  new: 'fill-blue-500',
  learning: 'fill-red-500',
  review: 'fill-green-500',
};

/**
 * Two-card deck with one dot per due-card color present (SPEC-066).
 * The dots are centered as a group inside the front card, which is painted
 * over the back card with the page background.
 */
export function ReviewDeckIcon({
  dots,
  dimmed,
  size = 24,
}: {
  dots: ReviewIndicatorDot[];
  dimmed: boolean;
  size?: number;
}) {
  const front = { left: 3, top: 6.5, width: 13.5, height: 15 };
  const centerX = front.left + front.width / 2;
  const centerY = front.top + front.height / 2;
  const spacing = 3.5;
  const firstDotX = centerX - ((dots.length - 1) * spacing) / 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={dimmed ? 'opacity-40' : undefined}
    >
      {/* Back card, peeking out top-right */}
      <rect
        x="8.25"
        y="2.75"
        width="12.75"
        height="15"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      {/* Front card, covering the overlap with the page background */}
      <rect
        x={front.left}
        y={front.top}
        width={front.width}
        height={front.height}
        rx="3.25"
        className="fill-background"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      {dots.map((dot, index) => (
        <circle
          key={dot}
          cx={firstDotX + index * spacing}
          cy={centerY}
          r="1.35"
          className={DOT_CLASS[dot]}
        />
      ))}
    </svg>
  );
}

/**
 * Quick access to the current pair's Review page. Its dots mirror the
 * review page's due-today counts from the shared stores (SPEC-066).
 */
export function ReviewButton() {
  const t = useT();
  const pathname = usePathname();
  const { l1, l2 } = useLanguage();
  const { savedWords } = useSavedWordsContext();
  const { review } = useSettingsContext();
  const { isPro } = useSubscriptionContext();
  const { store } = useSrs();

  const l2SavedWords = useMemo(() => savedWords[l2.code] ?? [], [savedWords, l2.code]);
  const l2Cards = useMemo(() => store.cards[l2.code] ?? {}, [store, l2.code]);
  const newCardLimit = effectiveDailyNewLimit(review.dailyNewLimit, isPro);
  const counts = useMemo(
    () => countDeckStates(l2SavedWords, l2Cards, {
      dailyNewLimit: newCardLimit,
      dayStartHour: review.dayStartHour,
      includePendingNew: true,
    }),
    [l2SavedWords, l2Cards, newCardLimit, review.dayStartHour],
  );
  const indicator = getReviewIndicatorState(counts);

  const reviewHref = `/${l1.code}/${l2.code}/${NAV_ROUTES.web.review}`;
  const active = pathname === reviewHref || pathname === `${reviewHref}/`;
  const icon = <ReviewDeckIcon dots={indicator.dots} dimmed={indicator.dimmed} />;
  const baseClass =
    'flex items-center justify-center rounded-lg p-2 text-muted-foreground transition-colors';

  if (indicator.dimmed) {
    return (
      <button
        type="button"
        disabled
        aria-label={t('title.review')}
        title={t('title.review')}
        data-testid="header-review-button"
        className={`${baseClass} cursor-default`}
      >
        {icon}
      </button>
    );
  }

  return (
    <Link
      href={reviewHref}
      aria-label={t('title.review')}
      title={t('title.review')}
      aria-current={active ? 'page' : undefined}
      data-testid="header-review-button"
      className={`${baseClass} hover:bg-muted hover:text-foreground`}
    >
      {icon}
    </Link>
  );
}
