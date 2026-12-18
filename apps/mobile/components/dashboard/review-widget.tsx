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
  new: 'text-level5-text',
  learning: 'text-level4-text',
  review: 'text-level7-text',
};

/** Review shows the due total or caught-up message and a three-way breakdown. */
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
        <ReviewCaughtUp wide={wide} />
      ) : (
        <View className="flex-1 justify-center gap-1.5">
          <Text className={`text-center font-bold leading-tight text-foreground ${wide ? 'text-2xl' : 'text-lg'}`}>
            {t('dashboard.review_total', { count: totalDue })}
          </Text>
          <ReviewNumbers counts={counts} wide={wide} />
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
        <View key={tone} style={{ flex: tone === 'review' ? 1.3 : 1 }} className="min-w-0 flex-col items-center">
          <Text
            className={`font-bold leading-none tabular-nums ${wide ? 'text-xl' : 'text-sm'} ${NUMBER_CLASSES[tone]}`}
          >
            {value}
          </Text>
          <Text
            className={`mt-1 max-w-full text-center text-muted-foreground ${wide ? 'text-xs' : 'text-[10px] leading-tight'}`}
            numberOfLines={2}
          >
            {t(key)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function ReviewCaughtUp({ wide }: { wide: boolean }) {
  const t = useT();
  return (
    <View className="flex-1 justify-center gap-1.5">
      <ReviewNumbers counts={{ newCount: 0, againCount: 0, reviewCount: 0 }} wide={wide} />
      <Text className={`text-center font-medium leading-tight text-foreground ${wide ? 'text-sm' : 'text-[11px]'}`}>
        {t('dashboard.caught_up')}
      </Text>
    </View>
  );
}
