import React, { useState } from 'react';
import { Keyboard, ScrollView, Text, View } from 'react-native';
import { Blocks, CaseSensitive, LayoutDashboard, Moon, Palette, SlidersHorizontal, Sun, Type } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import {
  DESIGN_WORKBENCH_LABELS,
  DESIGN_WORKBENCH_SECTIONS,
  type DesignWorkbenchSectionId,
  type VisualTheme,
} from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePalette } from '@/hooks/use-palette';
import { useResponsive } from '@/hooks/use-responsive';
import { useT } from '@/hooks/use-t';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/layout/PageContainer';
import { DropdownPicker } from '@/components/ui/dropdown-picker';
import { PageHeading } from '@/components/ui/page-heading';
import { Pressable } from '@/components/ui/pressable';
import { panel } from '@/components/ui/presentation';
import { DashboardGallery } from './dashboard-gallery';
import { ColorSection } from './color-section';
import { TextStatesSection } from './text-states-section';
import { TypographySection } from './typography-section';
import { ControlsSection } from './controls-section';

const icons = {
  dashboard: LayoutDashboard, color: Palette, 'text-states': CaseSensitive,
  typography: Type, controls: SlidersHorizontal,
};

/** One stack entry. Device back gestures still leave the Workbench. */
export function DesignWorkbench() {
  const t = useT();
  const { l1Lang } = useLanguage();
  const { isMd } = useResponsive();
  const colors = usePalette();
  const theme: VisualTheme = useColorScheme().colorScheme === 'dark' ? 'dark' : 'light';
  const ThemeIcon = theme === 'dark' ? Moon : Sun;
  const [current, setCurrent] = useState<DesignWorkbenchSectionId>('dashboard');
  const [visited, setVisited] = useState<DesignWorkbenchSectionId[]>(['dashboard']);
  const label = (id: DesignWorkbenchSectionId) => t(DESIGN_WORKBENCH_LABELS[id]);
  const select = (id: DesignWorkbenchSectionId) => {
    Keyboard.dismiss();
    if (!visited.includes(id)) setVisited([...visited, id]);
    setCurrent(id);
  };

  const sections: Record<DesignWorkbenchSectionId, React.ReactNode> = {
    dashboard: <DashboardGallery theme={theme} />,
    color: <ColorSection theme={theme} />,
    'text-states': <TextStatesSection />,
    typography: <TypographySection />,
    controls: <ControlsSection />,
  };

  return (
    <PageContainer maxWidth="7xl">
      <View className="flex-1 gap-4 px-4 pt-4">
        <PageHeading icon={Blocks} compact={!isMd} title={t('title.design_workbench')}
          description={isMd ? t('msg.design_workbench_desc') : undefined} />
        <View style={{ direction: l1Lang.direction }} className={cn('flex-1 gap-4', isMd && 'flex-row')}>
          {isMd ? (
            <ScrollView className="w-48 flex-grow-0" keyboardShouldPersistTaps="handled">
              <View className={cn(panel, 'gap-1 p-2')}>
                <View className="mb-1 flex-row items-center gap-2 border-b border-border px-3 pb-3 pt-2">
                  <ThemeIcon size={16} color={colors.foreground} />
                  <Text className="shrink text-sm font-semibold text-foreground">
                    {t(theme === 'dark' ? 'setting.dark' : 'setting.light')}
                  </Text>
                </View>
                {DESIGN_WORKBENCH_SECTIONS.map(id => {
                  const Icon = icons[id];
                  const selected = current === id;
                  return (
                    <Pressable key={id} testID={'design-category-' + id}
                      accessibilityRole="button" accessibilityState={{ selected }}
                      onPress={() => select(id)}
                      className={cn('min-h-11 flex-row items-center gap-2.5 rounded-lg border px-3 py-2 active:bg-muted',
                        selected ? 'border-highlight-foreground bg-muted' : 'border-transparent')}>
                      <Icon size={17} color={colors.highlightForeground} />
                      <Text className={cn('shrink text-sm', selected
                        ? 'font-bold text-highlight-foreground' : 'font-medium text-foreground')}>
                        {label(id)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          ) : (
            <DropdownPicker large value={current} options={[...DESIGN_WORKBENCH_SECTIONS]}
              getLabel={label} onChange={select} />
          )}
          {/* Mount on first visit. Keep scroll positions and local examples
              alive, and exclude inactive pages from accessibility traversal. */}
          {visited.map(id => (
            <ScrollView key={id} testID={'design-section-' + id}
              style={{ display: id === current ? 'flex' : 'none' }}
              accessibilityElementsHidden={id !== current}
              importantForAccessibility={id === current ? 'auto' : 'no-hide-descendants'}
              keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
              className="min-w-0 flex-1" contentContainerStyle={{ paddingBottom: 40 }}>
              {sections[id]}
            </ScrollView>
          ))}
        </View>
      </View>
    </PageContainer>
  );
}
