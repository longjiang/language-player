import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { chip } from '@/components/ui/presentation';
import { View, ScrollView, Text } from 'react-native';
import { useState } from 'react';
import { contrastRatio, hslChannelsToRgb, lightSemantic, darkSemantic, DASHBOARD_PREVIEWS, type VisualTheme } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { ReviewCaughtUp } from '../dashboard/review-widget';
import { renderWidget } from '../dashboard/render-widget';
import { DashboardWidgetShell } from '../dashboard/widget-shell';
import { WidgetSkeleton, WidgetMessage } from '../dashboard/widget-state';

export function DashboardGallery({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const { l1Lang } = useLanguage();
  const rtl = l1Lang.direction === 'rtl';
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState(0);
  const { widget, size, skeleton } = DASHBOARD_PREVIEWS[index]!;
  const palette = theme === 'dark' ? darkSemantic : lightSemantic;
  const ratio = contrastRatio(hslChannelsToRgb(palette.background), hslChannelsToRgb(palette.card));
  const width = size.cols * 176 - 12;
  const height = size.rows * 176 - 12;
  const collection = widget.id === 'channels' || widget.id === 'books';
  const words = widget.id === 'saved-words';
  const labels = [t('label.tokenized_text_preview'), t('msg.loading'), t('msg.no_results')];
  const preview = mode === 0 ? renderWidget(widget.id, 0, undefined, size) : (
    <DashboardWidgetShell id={widget.id} title={t(widget.titleKey)} compact={size.cols === 1}>
      {mode === 1 ? <WidgetSkeleton variant={skeleton}
        columns={collection ? 4 : words && size.rows === 2 ? 3 : 2}
        rows={collection ? size.rows : words ? size.rows + 2 : undefined} /> : widget.id === 'review'
        ? <ReviewCaughtUp wide={size.cols === 2} /> : <WidgetMessage message={t('msg.no_results')} />}
    </DashboardWidgetShell>
  );
  return (
    <View className="mb-6 gap-3 bg-background py-3">
      <Text className={cn('text-xl font-semibold text-foreground', rtl && 'text-right')}>{t('title.dashboard')}</Text>
      <Text className={cn('text-sm text-muted-foreground', rtl && 'text-right')}>{t('label.contrast_ratio')} · {ratio.toFixed(2)}:1</Text>
      {[DASHBOARD_PREVIEWS.map(p => t(p.widget.titleKey) + ' ' + p.label), labels].map((list, row) => (
        <ScrollView horizontal key={row} style={{ direction: l1Lang.direction }}
          contentContainerStyle={{ flexGrow: 1, gap: 8 }}>
          {list.map((label, i) => (
            <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: (row ? mode : index) === i }}
              onPress={() => row ? setMode(i) : setIndex(i)} className={cn(chip, 'min-h-11 justify-center px-3', (row ? mode : index) === i && 'border-highlight-foreground bg-highlight/50')}>
              <Text className={(row ? mode : index) === i ? 'font-bold text-highlight-foreground' : 'text-foreground'}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ))}
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: rtl ? 'flex-end' : 'flex-start' }}>
        <View style={{ width, height }}>{preview}</View>
      </ScrollView>
    </View>
  );
}
