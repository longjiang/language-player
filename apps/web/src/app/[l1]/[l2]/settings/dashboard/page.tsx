'use client';

import { SettingsRoute } from '@/components/settings/settings-route';

/**
 * `/[l1]/[l2]/settings/dashboard` deep-link target (SPEC-146). The dashboard
 * header links here; Settings opens on the Dashboard category.
 */
export default function DashboardSettingsRoute() {
  return <SettingsRoute category="dashboard" />;
}
