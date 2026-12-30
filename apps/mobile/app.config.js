// Dynamic Expo config per SPEC-076: reads the product version and shared
// store build number from packages/shared/src/version.json so there is a
// single source of truth across web, mobile, and the release tooling.
const {
  PRODUCT_VERSION,
  PRODUCT_BUILD_NUMBER,
} = require('../../packages/shared/src/version.json');
const { resolveNativeAnalytics } = require('./native-analytics-config');
const nativeAnalytics = resolveNativeAnalytics();

module.exports = {
  expo: {
    name: 'Language Player 3',
    slug: 'language-player',
    version: PRODUCT_VERSION,
    orientation: 'default',
    icon: './assets/icon.png',
    scheme: 'languageplayer',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    // Public boolean only: no config contents or paths in JS extras.
    extra: { nativeAnalyticsEnabled: nativeAnalytics.enabled },
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#1b1e3c',
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'ca.zerotohero.go',
      ...(nativeAnalytics.enabled ? { googleServicesFile: nativeAnalytics.iosPath } : {}),
      buildNumber: String(PRODUCT_BUILD_NUMBER),
      // Apple Developer Team (matches exportOptions.plist teamID). Without
      // this, a regenerated native project (expo prebuild) has no
      // DEVELOPMENT_TEAM and xcodebuild fails with "Signing for
      // 'LanguagePlayer3' requires a development team".
      appleTeamId: '9CS9PCBX32',
      infoPlist: {
        // The app only uses standard, exempt encryption (TLS/HTTPS through
        // Apple frameworks). ITSAppUsesNonExemptEncryption=false tells App
        // Store Connect this, so TestFlight skips the export-compliance
        // prompt ("Missing Compliance") and builds become available
        // immediately instead of waiting for a manual answer.
        ITSAppUsesNonExemptEncryption: false,
        // SPEC-150: real continuous reading only; no background recording.
        UIBackgroundModes: ['audio'],
        // No Firebase automatic AppDelegate/deep-link handling for optional analytics.
        ...(nativeAnalytics.enabled ? { FirebaseAppDelegateProxyEnabled: false } : {}),
      },
      associatedDomains: [
        'applinks:languageplayer.io',
        'applinks:language-player.netlify.app',
      ],
    },
    android: {
      versionCode: PRODUCT_BUILD_NUMBER,
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#1b1e3c',
      },
      package: 'ca.zerotohero.go',
      ...(nativeAnalytics.enabled ? { googleServicesFile: nativeAnalytics.androidPath } : {}),
      // SPEC-111 does not use foreground services. Block declarations left in
      // earlier generated projects or merged from an Android dependency.
      blockedPermissions: [
        'android.permission.FOREGROUND_SERVICE',
        'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
        'android.permission.FOREGROUND_SERVICE_MICROPHONE',
        'com.google.android.gms.permission.AD_ID',
      ],
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            { scheme: 'https', host: 'languageplayer.io', pathPrefix: '/' },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            {
              scheme: 'https',
              host: 'language-player.netlify.app',
              pathPrefix: '/',
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    web: {
      bundler: 'metro',
      output: 'static',
      favicon: './assets/favicon.png',
    },
    plugins: [
      ...(nativeAnalytics.enabled ? [
        // Firebase Apple SDK 13+ (RNFB 27) uses SPM; dynamic linkage required.
        ['expo-build-properties', { ios: { useFrameworks: 'dynamic' } }],
        '@react-native-firebase/app',
        ['@react-native-firebase/analytics', { ios: { withoutAdIdSupport: true, googleAppMeasurementOnDeviceConversion: false } }],
      ] : []),
      'expo-router',
      'expo-secure-store',
      'expo-font',
      'expo-localization',
      'expo-video',
      'expo-sharing',
      'expo-sqlite',
      'expo-splash-screen',
      'expo-web-browser',
      // Image reader (SPEC-090): "Select images" offers camera, photo library
      // and files. Photos only — no video capture.
      //
      // `microphonePermission: false` must NOT be set: expo-image-picker's plugin
      // then emits `<uses-permission android:name="android.permission.RECORD_AUDIO"
      // tools:node="remove"/>` and drops NSMicrophoneUsageDescription, which
      // silently strips the permission expo-audio needs (found when the first
      // capture build was checked with aapt2 and plutil). The mic is legitimately
      // used now — by task recording (SPEC-111) — so the string stays.
      [
        'expo-image-picker',
        {
          photosPermission:
            'Language Player opens the photo you pick so it can read the text in it.',
          cameraPermission:
            'Language Player uses the camera so you can photograph a page and read its text.',
        },
      ],
      // Task recordings (SPEC-111): speaking tasks record the student's answer.
      // The plugin adds NSMicrophoneUsageDescription and RECORD_AUDIO.
      [
        'expo-audio',
        {
          microphonePermission:
            'Language Player records your spoken answer for the current speaking task.',
          // Speaking takes finish when backgrounded (SPEC-111). The scoped iOS
          // reader media module declares audio playback above (not mic). Keep ordinary
          // microphone access, not either Android foreground service.
          enableBackgroundRecording: false,
          enableBackgroundPlayback: false,
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
  },
};
