import React from 'react';
import { View, Text } from 'react-native';
import { router, usePathname } from 'expo-router';
import { Bookmark } from 'lucide-react-native';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { usePalette } from '@/hooks/use-palette';
import { e2e } from '@/lib/e2e';
import { useReviewCounts } from '@/hooks/use-review-counts';

/** Current language's Saved Words shortcut and shared due-card total (SPEC-066). */
export function SavedWordsButton() {
  const t = useT();
  const pathname = usePathname();
  const colors = usePalette();
  const selected = pathname.endsWith('/saved-words');
  const { totalDue, loaded } = useReviewCounts();
  const label = loaded
    ? `${t('title.saved_words')} · ${t('dashboard.review_total', { count: totalDue })}`
    : t('title.saved_words');

  return (
    <Button
      onPress={() => router.push('/(tabs)/(vocab)/saved-words' as any)}
      variant="ghost"
      size="icon"
      className={selected ? 'relative size-11 shrink-0 bg-highlight' : 'relative size-11 shrink-0'}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      {...e2e('header-saved-words-button')}
    >
      <Bookmark size={20} color={selected ? colors.highlightForeground : colors.mutedForeground} fill={selected ? colors.highlightForeground : 'none'} />
      {loaded && totalDue > 0 && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute bottom-0 right-0 h-4 min-w-4 items-center justify-center rounded-full border border-card bg-destructive px-1"
        >
          <Text className="text-[10px] font-bold leading-3 text-destructive-foreground">
            {totalDue > 99 ? '99+' : totalDue}
          </Text>
        </View>
      )}
    </Button>
  );
}
