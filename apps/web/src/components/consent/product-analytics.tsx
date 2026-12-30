'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { CONSENT_CHANGE, CONSENT_STORAGE_SIGNAL, readConsent } from '@/lib/analytics-consent';
import { configuredAnalyticsId, syncProductAnalytics } from '@/lib/v3-analytics';

export function ProductAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    const refresh = () => syncProductAnalytics(configuredAnalyticsId(), readConsent(), pathname);
    const onStorage = (event: StorageEvent) => { if (event.key === CONSENT_STORAGE_SIGNAL) refresh(); };
    refresh();
    window.addEventListener('storage', onStorage);
    window.addEventListener(CONSENT_CHANGE, refresh);
    // A user may revoke in a second tab. Re-check before future activity.
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener(CONSENT_CHANGE, refresh);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [pathname]);
  return null;
}
