import React from 'react';
import { Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { cn } from '@/lib/utils';

interface PageHeadingProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  compact?: boolean;
  className?: string;
  testID?: string;
}

/** The title wraps independently of sibling actions and respects L1 direction. */
export function PageHeading({ icon: Icon, title, description, compact, className, testID }: PageHeadingProps) {
  const { l1Lang } = useLanguage();
  const { isSm } = useResponsive();
  const rtl = l1Lang.direction === 'rtl';
  const wide = isSm && !compact;
  return (
    <View className={cn('min-w-0 items-center', rtl ? 'flex-row-reverse' : 'flex-row', compact ? 'gap-2.5' : 'gap-3', className)}>
      <View
        accessible={false}
        className={cn('shrink-0 items-center justify-center bg-primary', compact ? 'size-8 rounded-lg' : wide ? 'size-12 rounded-2xl' : 'size-10 rounded-xl')}
      >
        <Icon size={compact ? 18 : wide ? 24 : 20} color={ICON_ON_PRIMARY} />
      </View>
      <View className="min-w-0 flex-1">
        <Text
          accessibilityRole="header"
          testID={testID}
          className={cn('font-bold text-foreground', rtl && 'text-right', compact ? (isSm ? 'text-xl' : 'text-lg') : wide ? 'text-3xl' : 'text-2xl')}
        >
          {title}
        </Text>
        {description ? (
          <Text className={cn('mt-1 text-sm text-muted-foreground', rtl && 'text-right')}>{description}</Text>
        ) : null}
      </View>
    </View>
  );
}
