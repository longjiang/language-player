'use client';

import { DASHBOARD_WIDGETS, isDashboardWidgetEnabled } from '@langplayer/shared';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { ToggleRow } from '@/components/settings/ToggleRow';

/**
 * Settings > Dashboard — one global switch per widget (SPEC-146).
 *
 * The map is additive in SettingsV2, so it follows the existing local
 * persistence and cloud sync. Unavailable widgets stay visible in the list
 * only as an explanation and cannot be toggled for that L2.
 */
export function DashboardSettings() {
  const t = useT();
  const { dashboard, updateDashboardWidget } = useSettingsContext();

  return (
    <section className="px-5 py-5">
      <h2 className="text-xl font-semibold">{t('title.dashboard')}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('dashboard.settings_subtitle')}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('dashboard.settings_scope')}
      </p>

      <div className="mt-4 divide-y divide-border rounded-lg border border-border">
        {DASHBOARD_WIDGETS.map((widget) => (
          <div key={widget.id} className="px-4 py-2.5">
            <ToggleRow
              label={t(widget.titleKey)}
              checked={isDashboardWidgetEnabled(dashboard, widget.id)}
              onChange={(checked) => updateDashboardWidget(widget.id, checked)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
