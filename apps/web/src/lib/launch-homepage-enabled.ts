export const launchHomepageEnabled =
  process.env.NEXT_PUBLIC_LAUNCH_HOMEPAGE_ENABLED === '1' ||
  (process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_LAUNCH_HOMEPAGE_ENABLED !== '0');

/** An explicit landing-only preference, not the selected learning language. */
export const LANDING_LOCALE_COOKIE = 'lp_landing_locale';
export const LANDING_LOCALE_HEADER = 'x-lp-landing-locale';
