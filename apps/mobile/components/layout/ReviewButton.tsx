import React, { useMemo } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { countDeckStates, effectiveDailyNewLimit } from '@langplayer/utils';
import {
  getReviewIndicatorState,
  NAV_ROUTES,
  type ReviewIndicatorDot,
} from '@langplayer/shared';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSrs } from '@/contexts/SrsContext';
import { ICON_MUTED } from '@/lib/theme-colors';
import { e2e } from '@/lib/e2e';

const DOT_CLASS: Record<ReviewIndicatorDot, string> = {
  new: 'bg-blue-500',
  learning: 'bg-red-500',
  review: 'bg-green-500',
};

/**
 * Two-card deck with one dot per due-card color present (SPEC-066).
 * The dots are centered as a group inside the front card, which is painted
 * over the back card with the page background.
 */
export function ReviewDeckIcon({
  dots,
  dimmed,
}: {
  dots: ReviewIndicatorDot[];
  dimmed: boolean;
}) {
  const front = { left: 3, top: 6.5, width: 13.5, height: 15 };

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 24, height: 24, opacity: dimmed ? 0.4 : 1 }}
    >
      {/* Back card, peeking out top-right */}
      <View
        style={{
          position: 'absolute',
          left: 8.25,
          top: 2.75,
          width: 12.75,
          height: 15,
          borderRadius: 3,
          borderWidth: 1.6,
          borderColor: ICON_MUTED,
        }}
      />
      {/* Front card, covering the overlap with the page background */}
      <View
        className="bg-background"
        style={{
          position: 'absolute',
          left: front.left,
          top: front.top,
          width: front.width,
          height: front.height,
          borderRadius: 3.25,
          borderWidth: 1.6,
          borderColor: ICON_MUTED,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: front.left,
          top: front.top,
          width: front.width,
          height: front.height,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1.2,
        }}
      >
        {dots.map((dot) => (
          <View
            key={dot}
            className={DOT_CLASS[dot]}
            style={{ width: 2.1, height: 2.1, borderRadius: 999 }}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Quick access to the current pair's Review page. Its dots mirror the
 * review page's due-today counts from the shared stores (SPEC-066).
 */
export function ReviewButton() {
  const t = useT();
  const { l2Lang } = useLanguage();
  const { savedWords } = useSavedWords();
  const { review } = useSettingsContext();
  const { isPro } = useSubscription();
  const { store } = useSrs();

  const l2SavedWords = useMemo(() => savedWords[l2Lang.code] ?? [], [savedWords, l2Lang.code]);
  const l2Cards = useMemo(() => store.cards[l2Lang.code] ?? {}, [store, l2Lang.code]);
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
  const href = NAV_ROUTES.mobile.review;

  return (
    <Button
      onPress={() => router.push(href as any)}
      variant="ghost"
      size="icon"
      disabled={indicator.dimmed}
      className={indicator.dimmed ? 'opacity-100' : undefined}
      accessibilityLabel={t('title.review')}
      accessibilityRole="button"
      accessibilityState={{ disabled: indicator.dimmed }}
      {...e2e('header-review-button')}
    >
      <ReviewDeckIcon dots={indicator.dots} dimmed={indicator.dimmed} />
    </Button>
  );
}
