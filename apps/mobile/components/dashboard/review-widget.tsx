import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { RotateCcw } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetSignInState } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

const NUMBER_CLASSES: Record<'new' | 'learning' | 'review', string> = {
  new: 'text-blue-500',
  learning: 'text-red-500',
  review: 'text-green-500',
};

/**
 * Review — big color-coded due numbers with labels underneath, then the total
 * due after a clear gap. The 2×1 variant enlarges the typography (SPEC-146
 * follow-up). No carousel; the title, chevron and the loaded signed-in body all
 * open Review. Counts use the same shared calculation as the header button.
 */
export function ReviewWidget({ size }: DashboardWidgetProps) {
  const t = useT();
  const { loading: authLoading, user } = useAuth();
  const { counts, totalDue, loaded } = useReviewCounts();
  const signedIn = !authLoading && !!user;
  const wide = size?.cols === 2;
  const reviewHref = '/(tabs)/(vocab)/review';
  const open = () => router.push(reviewHref as any);
  const bodyTapTarget = signedIn && loaded;

  return (
    <DashboardWidgetShell
      id="review"
      title={t('title.review')}
      onTitlePress={open}
      icon={RotateCcw}
      compact={!wide}
      bodyClassName={wide ? 'px-3 pb-2' : 'px-2 pb-1.5'}
    >
      {bodyTapTarget ? (
        <Pressable
          onPress={open}
          accessibilityRole="link"
          accessibilityLabel={t('dashboard.open_section', { title: t('title.review') })}
          className="absolute inset-0 z-10 rounded-xl"
          testID="dashboard-review-body"
        />
      ) : null}
      {authLoading || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState onSignIn={() => router.push('/login' as any)} compact />
      ) : totalDue === 0 ? (
        <View className="flex-1 justify-center gap-1.5">
          <ReviewNumbers counts={{ newCount: 0, againCount: 0, reviewCount: 0 }} wide={wide} />
          <Text className={`text-center font-medium leading-tight text-foreground ${wide ? 'text-sm' : 'text-[11px]'}`}>
            {t('dashboard.caught_up')}
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/(vocab)/saved-words' as any)}
            accessibilityRole="link"
            className="relative z-20 mx-auto min-h-11 items-center justify-center rounded-md border border-input bg-background px-2"
          >
            <Text className="text-[10px] text-foreground">{t('action.add_saved_words')}</Text>
          </Pressable>
        </View>
      ) : (
        <View className="flex-1 justify-center gap-1.5">
          <ReviewNumbers counts={counts} wide={wide} />
          <Text className={`mt-1 text-center font-medium leading-tight text-muted-foreground ${wide ? 'text-sm' : 'text-[10px]'}`}>
            {t('dashboard.review_total', { count: totalDue })}
          </Text>
        </View>
      )}
    </DashboardWidgetShell>
  );
}

function ReviewNumbers({
  counts,
  wide,
}: {
  counts: { newCount: number; againCount: number; reviewCount: number };
  wide: boolean;
}) {
  const t = useT();
  const items = [
    ['new', counts.newCount, 'dashboard.review_new'],
    ['learning', counts.againCount, 'dashboard.review_learning'],
    ['review', counts.reviewCount, 'dashboard.review_review'],
  ] as const;
  return (
    <View className="flex-row text-center">
      {items.map(([tone, value, key]) => (
        <View key={tone} className="min-w-0 flex-1 flex-col items-center">
          <Text
            className={`font-bold leading-none tabular-nums ${wide ? 'text-4xl' : 'text-xl'} ${NUMBER_CLASSES[tone]}`}
          >
            {value}
          </Text>
          <Text
            className={`mt-1 max-w-full text-muted-foreground ${wide ? 'text-xs' : 'text-[9px] leading-none'}`}
            numberOfLines={1}
          >
            {t(key)}
          </Text>
        </View>
      ))}
    </View>
  );
}
