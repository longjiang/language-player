import React, { useEffect } from 'react';
import { ScrollView, Text } from 'react-native';
import { useT } from '@/hooks/use-t';
import { useProductAnalytics } from '@/hooks/use-product-analytics';
import { productAnalytics, productAnalyticsConfigured } from '@/lib/product-analytics';
import { ToggleRow } from './ToggleRow';

export function AnalyticsSettings() {
  const t = useT();
  const state = useProductAnalytics();
  useEffect(() => { if (productAnalyticsConfigured) void productAnalytics.initialize(); }, []);
  if (!productAnalyticsConfigured) return null;
  return (
    <ScrollView className="flex-1 px-4 py-3">
      <ToggleRow label={t('title.analytics')}
        desc={t('msg.mobile_analytics_desc')}
        value={state.choice === 'granted'}
        disabled={!state.ready || !state.available || state.pending}
        onValueChange={allowed => void productAnalytics.setChoice(allowed)} />
      {state.failed && <Text className="text-sm text-muted-foreground">{t('msg.mobile_analytics_error')}</Text>}
    </ScrollView>
  );
}
