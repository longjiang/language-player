/** SPEC-161. Build-only inputs. Never log configuration file content. */
const fs = require('node:fs');
const path = require('node:path');
const plist = require('@expo/plist').default;
const PROJECT = 'language-player-v3';
const NUMBER = '906937907559';
const BUNDLE = 'ca.zerotohero.go';
const FIREBASE_MODULES = ['@react-native-firebase/app', '@react-native-firebase/analytics'];
const IOS_APP = '1:906937907559:ios:2be65812ba30f530d197c2';
const ANDROID_APP = '1:906937907559:android:1c047ebabea8e502d197c2';

function readInput(value, label) {
  if (!value) throw new Error('SPEC-161: supply ' + label + ' when LP_NATIVE_ANALYTICS=1');
  const file = path.resolve(__dirname, value);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error('SPEC-161: missing ' + label);
  try { return { file, contents: fs.readFileSync(file, 'utf8') }; }
  catch { throw new Error('SPEC-161: cannot read ' + label); }
}

function resolveNativeAnalytics(env = process.env, checkManifest = true) {
  const enabled = env.LP_NATIVE_ANALYTICS === '1';
  if (checkManifest) {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    const excluded = manifest.expo?.autolinking?.exclude || [];
    const anyExcluded = FIREBASE_MODULES.some(name => excluded.includes(name));
    if (enabled && anyExcluded) throw new Error('SPEC-161: prepare the isolated analytics build before prebuild');
    if (!enabled && !FIREBASE_MODULES.every(name => excluded.includes(name))) throw new Error('SPEC-161: restore ordinary-build autolinking exclusions before a non-analytics build');
  }
  if (!enabled) return { enabled: false };
  try {
    const android = readInput(env.LP_FIREBASE_ANDROID_CONFIG, 'LP_FIREBASE_ANDROID_CONFIG');
    const ios = readInput(env.LP_FIREBASE_IOS_CONFIG, 'LP_FIREBASE_IOS_CONFIG');
    let a, i;
    try {
      a = JSON.parse(android.contents);
      i = plist.parse(ios.contents);
    } catch {
      throw new Error('SPEC-161: invalid Firebase configuration file format');
    }
    const clients = Array.isArray(a.client) ? a.client : [];
    if (a.project_info?.project_id !== PROJECT || a.project_info?.project_number !== NUMBER ||
      clients.length !== 1 || clients[0]?.client_info?.mobilesdk_app_id !== ANDROID_APP ||
      clients[0]?.client_info?.android_client_info?.package_name !== BUNDLE ||
      i.PROJECT_ID !== PROJECT || String(i.GCM_SENDER_ID) !== NUMBER ||
      i.GOOGLE_APP_ID !== IOS_APP || i.BUNDLE_ID !== BUNDLE) {
      throw new Error('SPEC-161: mismatched V3 Firebase project, app or package/bundle ID');
    }
    return { enabled: true, androidPath: android.file, iosPath: ios.file };
  } catch (error) {
    // Never serialize the underlying parsed files.
    if (error instanceof Error && error.message.startsWith('SPEC-161:')) throw error;
    throw new Error('SPEC-161: Firebase configuration validation failed');
  }
}

module.exports = { resolveNativeAnalytics, FIREBASE_MODULES };
