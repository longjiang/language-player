import React from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RefreshCw, ScanText, WifiOff } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { recognitionFailureMessage, type RecognitionFailure } from '@/lib/reader-recognition-state';
import { ICON_MUTED } from '@/lib/theme-colors';

export function TextRecognitionError({ kind, source, onRetry, onOriginal, compact = false }: {
  kind: RecognitionFailure;
  source: 'pdf' | 'image';
  onRetry: () => void;
  onOriginal?: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const { offlineMode } = useSettingsContext();
  const { bottom } = useSafeAreaInsets();
  const offline = useEffectiveOffline();
  const currentKind = offline ? 'offline' : kind;
  const Icon = currentKind === 'offline' ? WifiOff : ScanText;
  const originalLabel = t(source === 'pdf' ? 'action.show_page' : 'action.show_image');

  return (
    <View
      className={compact
        ? 'flex-row items-center gap-2 border-t border-border bg-background px-4'
        : 'flex-1 items-center justify-center gap-3 px-8'}
      style={compact ? { paddingBottom: bottom } : undefined}
    >
      <Icon size={compact ? 16 : 26} color={ICON_MUTED} />
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        className={compact ? 'min-w-0 flex-1 text-xs text-muted-foreground' : 'text-center text-sm text-foreground'}
      >
        {t(recognitionFailureMessage(currentKind, source, offlineMode))}
      </Text>
      <View className="flex-row flex-wrap items-center justify-center gap-2">
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={t('action.retry')}
          className="min-h-11 flex-row items-center gap-1.5 rounded-md border border-border px-3 active:bg-muted"
        >
          <RefreshCw size={14} color={ICON_MUTED} />
          <Text className="text-xs font-medium text-foreground">{t('action.retry')}</Text>
        </Pressable>
        {!compact && onOriginal && (
          <Pressable
            onPress={onOriginal}
            accessibilityRole="button"
            className="min-h-11 justify-center rounded-md px-3 active:bg-muted"
          >
            <Text className="text-xs font-medium text-foreground">{originalLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
