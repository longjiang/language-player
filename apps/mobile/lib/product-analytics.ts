// SPEC-161: no analytics SDK import or access until opted-in native build.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { logwarn } from '@/lib/logger';
import { createProductAnalyticsController, type AnalyticsAdapter } from './product-analytics-controller';

const KEY = 'lp.native.analytics.consent.v1';
const IOS_ID = '1:906937907559:ios:2be65812ba30f530d197c2';
const ANDROID_ID = '1:906937907559:android:1c047ebabea8e502d197c2';

export const productAnalyticsConfigured =
  typeof __DEV__ !== 'undefined' && !__DEV__ &&
  (Platform.OS === 'ios' || Platform.OS === 'android') &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  Constants.expoConfig?.extra?.nativeAnalyticsEnabled === true;

async function loadAdapter(): Promise<AnalyticsAdapter> {
  if (!productAnalyticsConfigured) throw new Error('Analytics not enabled for this build');
  const [appModule, analytics] = await Promise.all([
    import('@react-native-firebase/app'),
    import('@react-native-firebase/analytics'),
  ]);
  const app = appModule.getApp();
  if (app.options.projectId !== 'language-player-v3' ||
    app.options.appId !== (Platform.OS === 'ios' ? IOS_ID : ANDROID_ID)) {
    throw new Error('Mismatched V3 Analytics app');
  }
  const instance = analytics.getAnalytics(app);
  return {
    setCollection: enabled => analytics.setAnalyticsCollectionEnabled(instance, enabled),
    setConsent: analyticsAllowed => analytics.setConsent(instance, {
      analytics_storage: analyticsAllowed,
      ad_storage: false,
      ad_user_data: false,
      ad_personalization: false,
    }),
    resetData: () => analytics.resetAnalyticsData(instance),
    screen: screen_name => analytics.logScreenView(instance, { screen_name, screen_class: screen_name }),
  };
}

export const productAnalytics = createProductAnalyticsController({
  configured: productAnalyticsConfigured,
  loadAdapter,
  storage: {
    read: async () => {
      const choice = await AsyncStorage.getItem(KEY);
      return choice === 'granted' || choice === 'denied' ? choice : null;
    },
    write: async choice => AsyncStorage.setItem(KEY, choice),
  },
  // No exception details, screen data, account information or config data in logs.
  warn: () => logwarn('[LP Mobile] optional analytics unavailable; collection remains gated'),
});
