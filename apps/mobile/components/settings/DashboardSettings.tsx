import React from 'react';
import { View, ScrollView, Text } from 'react-native';
import { DASHBOARD_WIDGETS, isDashboardWidgetEnabled } from '@langplayer/shared';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { ToggleRow } from '@/components/settings/ToggleRow';

/**
 * Settings > Dashboard — one global switch per widget (SPEC-146), mobile port
 * of the web component. The map is additive in SettingsV2 (`dashboard`), so it
 * follows the existing local persistence and cloud sync with per-widget
 * timestamps. All available widgets default to on (missing id = on).
 */
export function DashboardSettings() {
  const t = useT();
  const { dashboard, updateDashboardWidget, loaded, cloudHydrated } = useSettingsContext();

  return (
    <ScrollView className="flex-1 bg-background" testID="dashboard-settings">
      <View className="px-4 pt-6 pb-8">
        <Text className="text-xl font-semibold text-foreground">{t('title.dashboard')}</Text>
        <Text className="mt-1 text-sm text-muted-foreground">{t('dashboard.settings_subtitle')}</Text>
        <Text className="mt-1 text-xs text-muted-foreground">{t('dashboard.settings_scope')}</Text>

        <View className="mt-4 rounded-lg border border-border">
          {DASHBOARD_WIDGETS.map((widget, index) => (
            <View
              key={widget.id}
              className={`px-4 py-2 ${index > 0 ? 'border-t border-border' : ''}`}
            >
              <ToggleRow
                label={t(widget.titleKey)}
                value={isDashboardWidgetEnabled(dashboard, widget.id)}
                onValueChange={(checked) => updateDashboardWidget(widget.id, checked)}
                disabled={!loaded || !cloudHydrated}
              />
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
