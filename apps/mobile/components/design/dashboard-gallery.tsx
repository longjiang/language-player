import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { panel, segment, segmentLabel } from '@/components/ui/presentation';
import { DropdownPicker } from '@/components/ui/dropdown-picker';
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
    <View className={cn(panel, 'overflow-hidden')}>
      <View className="gap-3 p-4">
        <Text className="self-start text-xl font-bold text-foreground">{t('title.dashboard')}</Text>
        <DropdownPicker large value={String(index)} options={DASHBOARD_PREVIEWS.map((_, i) => String(i))}
          getLabel={value => {
            const item = DASHBOARD_PREVIEWS[Number(value)]!;
            return t(item.widget.titleKey) + ' ' + item.label;
          }}
          onChange={value => setIndex(Number(value))} />
        <View className="flex-row flex-wrap gap-1 rounded-xl bg-muted p-1">
          {labels.map((label, i) => (
            <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: mode === i }}
              onPress={() => setMode(i)}
              className={cn('min-h-11 grow items-center justify-center rounded-lg px-2 py-1', segment(mode === i))}>
              <Text className={cn('text-center text-sm', segmentLabel(mode === i))}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <View className="size-4 rounded border border-border bg-background" />
          <View className="size-4 rounded border border-border bg-card" />
          <Text className="text-xs text-muted-foreground">{t('label.contrast_ratio')}</Text>
          <Text className="text-xs font-semibold text-foreground">{ratio.toFixed(2)}:1</Text>
        </View>
      </View>
      <ScrollView horizontal className="border-t border-border bg-background"
        style={{ direction: rtl ? 'rtl' : 'ltr' }}
        contentContainerStyle={{ flexGrow: 1, padding: 12 }}>
        <View style={{ width, height, marginHorizontal: 'auto' }}>{preview}</View>
      </ScrollView>
    </View>
  );
}
