import React from 'react';
import { View, Text, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { CircleAlert, LogIn, type LucideIcon } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';

export type WidgetSkeletonVariant = 'strip' | 'grid' | 'tile' | 'lines';

/** Low-emphasis skeleton in the widget's fixed footprint (no layout shift). */
export function WidgetSkeleton({
  variant = 'lines',
  style,
}: {
  variant?: WidgetSkeletonVariant;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useT();
  const blocks = variant === 'strip' ? 3 : variant === 'grid' ? 4 : 1;
  const block = 'rounded-lg bg-muted';
  return (
    <View
      accessibilityLabel={t('msg.loading')}
      accessibilityRole="progressbar"
      className="flex flex-1 flex-col p-3"
      style={style}
    >
      {variant === 'strip' && (
        <View className="flex-1 flex-row gap-2">
          {Array.from({ length: blocks }, (_, index) => (
            <View key={index} className={`flex-1 ${block}`} />
          ))}
        </View>
      )}
      {variant === 'grid' && (
        <View className="flex-1 flex-row flex-wrap gap-2">
          {Array.from({ length: blocks }, (_, index) => (
            <View key={index} className={`${block}`} style={{ width: '48%', flexGrow: 1, minHeight: '40%' }} />
          ))}
        </View>
      )}
      {variant === 'tile' && <View className={`flex-1 ${block}`} />}
      {variant === 'lines' && (
        <View className="flex-1 justify-center gap-2">
          <View className="h-3 w-3/4 rounded bg-muted" />
          <View className="h-3 w-1/2 rounded bg-muted" />
          <View className="mt-1 h-6 w-24 rounded-md bg-muted" />
        </View>
      )}
    </View>
  );
}

interface WidgetMessageProps {
  icon?: LucideIcon;
  message: React.ReactNode;
  detail?: React.ReactNode;
  action?: { label: string; onPress: () => void };
  tone?: 'empty' | 'error' | 'gate';
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shared compact empty / error / gate body. It stays inside the widget's fixed
 * footprint and always offers the relevant next action. Every action meets the
 * 44-point touch target (SPEC-146 § Platform parity and accessibility).
 */
export function WidgetMessage({
  icon: Icon,
  message,
  detail,
  action,
  tone = 'empty',
  compact = false,
  style,
}: WidgetMessageProps) {
  return (
    <View
      className={`flex-1 flex-col items-center justify-center gap-1.5 px-3 ${compact ? 'py-2' : 'py-3'}`}
      style={style}
    >
      {Icon && (
        <Icon size={compact ? 20 : 24} color={ICON_MUTED} />
      )}
      <Text className="max-w-full text-center text-xs leading-snug text-muted-foreground">
        {message}
      </Text>
      {detail && (
        <Text className="max-w-full text-center text-[11px] leading-snug text-destructive">
          {detail}
        </Text>
      )}
      {action && (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          className={`mt-1 min-h-11 items-center justify-center rounded-md px-3 py-2 active:opacity-80 ${
            tone === 'error' ? 'border border-input bg-background' : 'bg-primary'
          }`}
        >
          <Text className={`text-center text-xs font-medium ${tone === 'error' ? 'text-foreground' : 'text-primary-foreground'}`}>
            {action.label}
          </Text>
        </Pressable>
      )}
      {Icon === undefined && null}
    </View>
  );
}

/** Error is never empty (SPEC-146 § Empty, loading, error and account states). */
export function WidgetErrorState({
  onRetry,
  message,
  compact = false,
  style,
}: {
  onRetry: () => void;
  message?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useT();
  return (
    <WidgetMessage
      icon={CircleAlert}
      tone="error"
      message={message ?? t('dashboard.load_failed')}
      action={{ label: t('action.retry'), onPress: onRetry }}
      compact={compact}
      style={style}
    />
  );
}

/** Signed-out account-backed widgets show sign-in instead of a false empty state. */
export function WidgetSignInState({
  onSignIn,
  message,
  compact = false,
  style,
}: {
  onSignIn: () => void;
  message?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useT();
  return (
    <WidgetMessage
      icon={LogIn}
      tone="gate"
      message={message ?? t('dashboard.sign_in_prompt')}
      action={{ label: t('action.sign_in'), onPress: onSignIn }}
      compact={compact}
      style={style}
    />
  );
}
