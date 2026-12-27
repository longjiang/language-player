import { useMemo } from 'react';
import { countDeckStates, effectiveDailyNewLimit } from '@langplayer/utils';
import { getReviewIndicatorState } from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSavedWordsContext } from '@/contexts/SavedWordsContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSrs } from '@/contexts/SrsContext';

/**
 * Mobile counterpart of web's `useReviewCounts` (SPEC-066 / SPEC-146): one
 * implementation of the header Saved Words badge's due-today counts, shared by the
 * header and the dashboard Review widget so the two can never drift.
 */
export function useReviewCounts() {
  const { l2Lang } = useLanguage();
  const l2Code = l2Lang.code;
  const { savedWords, loaded: savedWordsLoaded } = useSavedWordsContext();
  const { review } = useSettingsContext();
  const { isPro } = useSubscription();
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
    loaded: savedWordsLoaded !== false && srsLoaded !== false,
  };
}
