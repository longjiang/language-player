import React from 'react';
import { SettingsRoute } from '@/components/settings/SettingsRoute';

/**
 * `app/(tabs)/(me)/settings/dashboard.tsx` deep-link target (ADR-0042): opens
 * the app-wide settings modal on the Dashboard category (SPEC-146).
 */
export default function DashboardSettingsRoute() {
  return <SettingsRoute category="dashboard" />;
}
