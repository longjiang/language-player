import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useSegments } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { useProductAnalytics } from '@/hooks/use-product-analytics';
import { productAnalytics, productAnalyticsConfigured } from '@/lib/product-analytics';
import { safeNativeScreen } from '@/lib/product-analytics-controller';

/** SPEC-161: mounted in the anonymous app shell; never reads auth or learner data. */
export function ProductAnalyticsBridge() {
  const segments = useSegments();
  const t = useT();
  const state = useProductAnalytics();
  const prompted = useRef(false);
  const screen = safeNativeScreen(segments);

  useEffect(() => {
    if (productAnalyticsConfigured) void productAnalytics.initialize();
  }, []);
  useEffect(() => {
    if (!productAnalyticsConfigured || !state.ready || !state.available ||
        state.choice !== null || state.pending || state.failed ||
        !screen || prompted.current) return;
    prompted.current = true;
    Alert.alert(t('title.analytics'), t('msg.mobile_analytics_desc'), [
      { text: t('action.decline_analytics'), onPress: () => void productAnalytics.setChoice(false) },
      { text: t('action.allow_analytics'), onPress: () => void productAnalytics.setChoice(true) },
    ], { cancelable: false });
  }, [screen, state.ready, state.available, state.choice, state.pending, state.failed, t]);
  useEffect(() => {
    if (productAnalyticsConfigured) void productAnalytics.trackScreen(screen);
  }, [screen, state.active]);
  return null;
}
