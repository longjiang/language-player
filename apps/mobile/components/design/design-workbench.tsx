import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { useT } from '@/hooks/use-t';
import { PageContainer } from '@/components/layout/PageContainer';
import {
  DESIGN_WORKBENCH_SECTIONS,
  type DesignWorkbenchSectionId,
  type VisualTheme,
} from '@langplayer/shared';
import { DashboardGallery } from './dashboard-gallery';
import { ColorSection } from './color-section';
import { TextStatesSection } from './text-states-section';
import { TypographySection } from './typography-section';
import { ControlsSection } from './controls-section';

/**
 * Design Workbench, mobile (SPEC-142 Task 3).
 *
 * The sections and their order come from the shared list. The Workbench
 * follows the app's color scheme; it never changes the saved theme. Color
 * ratios are computed for the scheme currently applied.
 */
export function DesignWorkbench() {
  const t = useT();
  const { colorScheme } = useColorScheme();
  const theme: VisualTheme = colorScheme === 'light' ? 'light' : 'dark';

  const sections: Record<DesignWorkbenchSectionId, React.ReactNode> = {
    color: <><DashboardGallery theme={theme} /><ColorSection theme={theme} /></>,
    'text-states': <TextStatesSection />,
    typography: <TypographySection />,
    controls: <ControlsSection />,
  };

  return (
    <PageContainer maxWidth="7xl">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, gap: 24 }}
      >
        <View>
          <Text className="text-3xl font-bold text-foreground">
            {t('title.design_workbench')}
          </Text>
          <Text className="mt-2 text-base text-muted-foreground">
            {t('msg.design_workbench_desc')}
          </Text>
        </View>
        {DESIGN_WORKBENCH_SECTIONS.map((section) => (
          <View key={section}>{sections[section]}</View>
        ))}
      </ScrollView>
    </PageContainer>
  );
}
