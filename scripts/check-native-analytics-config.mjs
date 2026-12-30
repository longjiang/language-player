#!/usr/bin/env node
// Synthetic config QA only, no Google traffic, no native binaries and no real service config.
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
if (!process.argv.includes('--isolated-checkout')) throw new Error('Run only in an isolated checkout.');
const root = fileURLToPath(new URL('..', import.meta.url));
const mobile = resolve(root, 'apps/mobile');
const manifest = resolve(mobile, 'package.json');
const original = readFileSync(manifest, 'utf8');
const dir = mkdtempSync(resolve(tmpdir(), 'lp-native-config-test-'));
const require = createRequire(import.meta.url);
const { resolveNativeAnalytics } = require('../apps/mobile/native-analytics-config');
const plist = require('@expo/plist').default;
const project = 'language-player-v3', number = '906937907559', bundle = 'ca.zerotohero.go';
const iosApp = '1:906937907559:ios:2be65812ba30f530d197c2';
const androidApp = '1:906937907559:android:1c047ebabea8e502d197c2';
const androidPath = resolve(dir, 'google-services.json');
const iosPath = resolve(dir, 'GoogleService-Info.plist');
const off = { ...process.env, LP_NATIVE_ANALYTICS: '0' };
const on = { ...process.env, LP_NATIVE_ANALYTICS: '1', LP_FIREBASE_ANDROID_CONFIG: androidPath, LP_FIREBASE_IOS_CONFIG: iosPath };
function runNode(args, env, cwd = root) {
  return execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
function inspectConfig(env) {
  return JSON.parse(runNode(['-e', 'process.stdout.write(JSON.stringify(require("./app.config.js").expo))'], env, mobile));
}
function linkedModules(platform, env) {
  const config = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/expo-modules-autolinking'), [
    'react-native-config', '--project-root', mobile, '--platform', platform, '--json',
  ], { cwd: root, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  return Object.keys(config.dependencies).filter(name => name.startsWith('@react-native-firebase/')).sort();
}
try {
  writeFileSync(androidPath, JSON.stringify({
    project_info: { project_id: project, project_number: number },
    client: [{ client_info: { mobilesdk_app_id: androidApp, android_client_info: { package_name: bundle } },
      api_key: [{ current_key: 'SYNTHETIC_LOCAL_TEST_NOT_VALID' }] }], configuration_version: '1',
  }), { mode: 0o600 });
  writeFileSync(iosPath, plist.build({
    PROJECT_ID: project, GCM_SENDER_ID: number, BUNDLE_ID: bundle, GOOGLE_APP_ID: iosApp,
    API_KEY: 'SYNTHETIC_LOCAL_TEST_NOT_VALID', IS_ANALYTICS_ENABLED: true,
  }), { mode: 0o600 });

  const ordinary = inspectConfig(off);
  assert.equal(ordinary.extra.nativeAnalyticsEnabled, false);
  assert.ok(!ordinary.ios.googleServicesFile && !ordinary.android.googleServicesFile);
  assert.deepEqual(linkedModules('ios', off), []);
  assert.deepEqual(linkedModules('android', off), []);
  console.log('PASS ordinary build has no Firebase native autolinking/config dependency');

  assert.throws(() => resolveNativeAnalytics(on), /prepare the isolated/);
  assert.throws(() => resolveNativeAnalytics({ LP_NATIVE_ANALYTICS: '1' }, false), /supply/);
  assert.equal(resolveNativeAnalytics(on, false).enabled, true);
  const bad = resolve(dir, 'wrong.json');
  writeFileSync(bad, JSON.stringify({ project_info: { project_id: 'classic-not-v3' }, client: [] }));
  assert.throws(() => resolveNativeAnalytics({ ...on, LP_FIREBASE_ANDROID_CONFIG: bad }, false), /mismatched/);
  console.log('PASS missing, mismatched, and unprepared analytics inputs fail closed');

  runNode(['scripts/prepare-native-analytics.mjs', '--enable', '--isolated-checkout'], on);
  const enabled = inspectConfig(on);
  assert.equal(enabled.extra.nativeAnalyticsEnabled, true);
  assert.equal(enabled.ios.googleServicesFile, iosPath);
  assert.equal(enabled.android.googleServicesFile, androidPath);
  assert.ok(enabled.android.blockedPermissions.includes('com.google.android.gms.permission.AD_ID'));
  assert.equal(enabled.ios.infoPlist.FirebaseAppDelegateProxyEnabled, false);
  assert.deepEqual(linkedModules('ios', on), ['@react-native-firebase/analytics', '@react-native-firebase/app']);
  assert.deepEqual(linkedModules('android', on), ['@react-native-firebase/analytics', '@react-native-firebase/app']);
  const plugin = enabled.plugins.find(x => Array.isArray(x) && x[0] === '@react-native-firebase/analytics');
  assert.equal(plugin[1].ios.withoutAdIdSupport, true);
  assert.equal(plugin[1].ios.googleAppMeasurementOnDeviceConversion, false);
  const props = enabled.plugins.find(x => Array.isArray(x) && x[0] === 'expo-build-properties');
  assert.equal(props[1].ios.useFrameworks, 'dynamic');
  const rn = JSON.parse(readFileSync(resolve(mobile, 'firebase.json'), 'utf8'))['react-native'];
  for (const key of [
    'analytics_auto_collection_enabled', 'analytics_default_allow_analytics_storage',
    'analytics_default_allow_ad_storage', 'analytics_default_allow_ad_user_data',
    'analytics_default_allow_ad_personalization_signals', 'analytics_idfv_collection_enabled',
    'google_analytics_adid_collection_enabled', 'google_analytics_ssaid_collection_enabled',
    'google_analytics_automatic_screen_reporting_enabled', 'google_analytics_registration_with_ad_network_enabled',
    'app_data_collection_default_enabled',
  ]) assert.equal(rn[key], false, key);
  console.log('PASS enabled config links only Firebase App + Analytics; default collection/ads/device-ID/auto screen flags false, no-IDFA dynamic SPM');
  runNode(['scripts/prepare-native-analytics.mjs', '--restore'], off);
  assert.equal(readFileSync(manifest, 'utf8'), original);
  assert.deepEqual(linkedModules('ios', off), []);
  assert.deepEqual(linkedModules('android', off), []);
  console.log('PASS restored original tracked ordinary-build exclusions exactly');
} finally {
  // Keep the isolated source branch clean even on test failure.
  writeFileSync(manifest, original);
  rmSync(dir, { recursive: true, force: true });
}
