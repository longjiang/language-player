import { describe, expect, it } from 'vitest';
import { createSettingsV2, normalizeSettingsV2 } from './types';
import {
  GET_APPS_ANCHORS,
  GET_APPS_URL,
  PLATFORM_LINKS,
  PROMO_IDS,
  PROMO_SRC_VALUES,
  getAppsSrcUrl,
  getAppsUrl,
  isPromoDismissed,
  promoDismissalKey,
  withPromoDismissed,
} from './platforms';

describe('platform links (SPEC-133 §9.2)', () => {
  it('has one URL per surface, all https', () => {
    for (const url of Object.values(PLATFORM_LINKS)) {
      expect(url.startsWith('https://')).toBe(true);
    }
  });

  it('builds /get-apps URLs with authored anchors', () => {
    expect(getAppsUrl()).toBe(GET_APPS_URL);
    expect(getAppsUrl('mobile')).toBe(`${GET_APPS_URL}#mobile`);
  });

  it('keeps the campaign src values unique', () => {
    expect(new Set(PROMO_SRC_VALUES).size).toBe(PROMO_SRC_VALUES.length);
  });

  it('carries the campaign src and an anchor', () => {
    expect(getAppsSrcUrl('web-about')).toBe(`${GET_APPS_URL}?src=web-about`);
    expect(getAppsSrcUrl('ext-popup', 'mobile')).toBe(`${GET_APPS_URL}?src=ext-popup#mobile`);
  });

  // Regression: `getAppsSrcUrl` once concatenated the relative path onto
  // `GET_APPS_URL`, producing `/get-apps/get-apps` on every promo link that
  // leaves the app (SPEC-133 §9.4).
  it('always resolves to the /get-apps page, for every src and anchor', () => {
    for (const src of PROMO_SRC_VALUES) {
      for (const anchor of [undefined, ...Object.values(GET_APPS_ANCHORS)]) {
        const url = new URL(getAppsSrcUrl(src, anchor));
        expect(url.pathname).toBe('/get-apps');
        expect(url.searchParams.get('src')).toBe(src);
        expect(url.hash).toBe(anchor ? `#${anchor}` : '');
      }
    }
  });
});

describe('promo dismissals (SPEC-133 §9.5)', () => {
  it('scopes a dismissal to its platform class', () => {
    const dismissed = withPromoDismissed({}, PROMO_IDS.webTakeOnPhone, new Date('2026-12-08T00:00:00Z'));
    expect(isPromoDismissed(dismissed, PROMO_IDS.webTakeOnPhone)).toBe(true);
    // The same id dismissed as `browser` must not silence the `mobile` scope.
    expect(isPromoDismissed(dismissed, { ...PROMO_IDS.webTakeOnPhone, scope: 'mobile' })).toBe(false);
    expect(dismissed[promoDismissalKey('browser', PROMO_IDS.webTakeOnPhone.id)]).toBe(
      '2026-12-08T00:00:00.000Z',
    );
  });

  it('never mutates the input map', () => {
    const before = { 'browser:other': '2026-01-01T00:00:00.000Z' };
    const after = withPromoDismissed(before, PROMO_IDS.extensionReviewBanner);
    expect(before).not.toHaveProperty(promoDismissalKey('browser', PROMO_IDS.extensionReviewBanner.id));
    expect(after[promoDismissalKey('browser', PROMO_IDS.extensionReviewBanner.id)]).toBeTruthy();
    expect(after['browser:other']).toBe(before['browser:other']);
  });

  it('treats a missing or null map as nothing dismissed', () => {
    expect(isPromoDismissed(undefined, PROMO_IDS.webYoutubeExtension)).toBe(false);
    expect(isPromoDismissed(null, PROMO_IDS.webYoutubeExtension)).toBe(false);
    expect(isPromoDismissed({}, PROMO_IDS.webYoutubeExtension)).toBe(false);
  });
});

describe('SettingsV2.promoDismissals round-trip', () => {
  it('starts empty on fresh defaults', () => {
    expect(createSettingsV2().promoDismissals).toEqual({});
  });

  it('survives normalize and fills the field for older blobs', () => {
    const key = promoDismissalKey('browser', PROMO_IDS.webTakeOnPhone.id);
    const blob = { ...createSettingsV2(), promoDismissals: { [key]: '2026-12-08T00:00:00.000Z' } };
    expect(normalizeSettingsV2(blob).promoDismissals?.[key]).toBe('2026-12-08T00:00:00.000Z');

    const legacy = createSettingsV2() as unknown as Record<string, unknown>;
    delete legacy.promoDismissals;
    expect(normalizeSettingsV2(legacy as never).promoDismissals).toEqual({});
  });
});
