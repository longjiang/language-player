import { Blocks } from 'lucide-react-native';
import { PageHeading } from '@/components/ui/page-heading';
import React from 'react';
import { ScrollView, View } from 'react-native';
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
        keyboardShouldPersistTaps="handled"
        className="flex-1"
        contentContainerStyle={{ padding: 16, gap: 24 }}
      >
        <PageHeading icon={Blocks} title={t('title.design_workbench')} description={t('msg.design_workbench_desc')} />
        {DESIGN_WORKBENCH_SECTIONS.map((section) => (
          <View key={section}>{sections[section]}</View>
        ))}
      </ScrollView>
    </PageContainer>
  );
}
