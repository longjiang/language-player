'use client';

import { useMemo } from 'react';
import { countDeckStates, effectiveDailyNewLimit } from '@langplayer/utils';
import { getReviewIndicatorState } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useSrs } from '@/providers/srs-provider';

/**
 * One implementation of the header Saved Words badge's due-today counts (SPEC-066),
 * shared by the header and the dashboard Review widget (SPEC-146).
 */
export function useReviewCounts() {
  const { l1, l2 } = useLanguage();
  const l2Code = l2.code;
  const { savedWords, loaded: savedWordsLoaded } = useSavedWordsContext();
  const { review } = useSettingsContext();
  const { isPro } = useSubscriptionContext();
  const { store, loaded: srsLoaded } = useSrs();

  const l2SavedWords = useMemo(() => savedWords[l2Code] ?? [], [savedWords, l2Code]);
  const l2Cards = useMemo(() => store.cards[l2Code] ?? {}, [store, l2Code]);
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

  return {
    counts,
    indicator,
    totalDue: counts.newCount + counts.againCount + counts.reviewCount,
    l2Code,
    reviewHref: `/${l1.code}/${l2.code}/review`,
    // Mocks in older tests omit `loaded`; treat only an explicit `false` as pending.
    loaded: savedWordsLoaded !== false && srsLoaded !== false,
  };
}
