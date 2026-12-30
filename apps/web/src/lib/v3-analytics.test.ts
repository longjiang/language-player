// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { parseConsent, consentChoice } from './analytics-consent';
import { safePage, measurementId, mayMeasure } from './v3-analytics';

const cookie = (payload: unknown) => 'lp_consent=' + encodeURIComponent(JSON.stringify(payload));
const id = 'G-TESTONLY1'; // synthetic ID, never production
const yes = { v: 2 as const, analytics: true, affiliate: false, ts: 1234 };

describe('SPEC-161 consent', () => {
  it('does not treat v1 affiliate choice as analytics opt-in', () => {
    const consent = parseConsent(cookie({ ...yes, v: 1, affiliate: true }));
    expect(consent).toEqual({ ...yes, v: 1, analytics: false, affiliate: true });
    expect(mayMeasure(id, consent)).toBe(false);
  });
  it('preserves separate analytics and affiliate choices', () => {
    expect(consentChoice(false, true, true, 1234)).toEqual(yes);
    expect(consentChoice(true, false, true, 1234)).toEqual({ ...yes, affiliate: true, analytics: false });
    expect(mayMeasure(id, parseConsent(cookie(yes)))).toBe(true);
    expect(mayMeasure(id, parseConsent(cookie({ ...yes, analytics: 'true' })))).toBe(false);
    expect(mayMeasure(id, parseConsent('lp_consent=bad'))).toBe(false);
  });
  it('requires a valid public ID and canonical production host', () => {
    expect(measurementId(id, 'languageplayer.io', true)).toBe(id);
    expect(measurementId(id, 'languageplayer.io', false)).toBeNull();
    expect(measurementId(id, 'v2.languageplayer.io', true)).toBeNull();
    expect(measurementId(id, 'language-player.netlify.app', true)).toBeNull();
    expect(measurementId('V2-INVALID', 'languageplayer.io', true)).toBeNull();
    expect(mayMeasure(null, yes)).toBe(false);
  });
});

describe('SPEC-161 route sanitization', () => {
  it('never sends the source title, arbitrary IDs, query, fragment, or referrer', () => {
    expect(safePage('/en/zh/watch/private-video-123?search=example%40invalid.test#private')).toEqual({
      page_location: 'https://languageplayer.io/analytics-view/watch',
      page_title: 'watch', page_referrer: 'https://languageplayer.io/',
    });
    expect(safePage('/en/zh/reader/private.pdf')).toEqual(safePage('/ar/es/reader/another.pdf'));
    expect(safePage('/docs/secret-id')).toEqual(safePage('/docs'));
    expect(safePage('/auth/callback?token=demo')).toBeNull();
    expect(safePage('/en/zh/debug/secret')).toBeNull();
  });
});

describe('SPEC-161 Google tag wiring', () => {
  beforeEach(() => {
    vi.resetModules();
    document.head.querySelector('#lp-v3-google-tag')?.remove();
    Reflect.deleteProperty(window, 'gtag');
    Reflect.deleteProperty(window, 'dataLayer');
    Reflect.deleteProperty(window, 'ga-disable-' + id);
  });
  it('never inserts a tag or queues events before affirmative consent', async () => {
    const { syncProductAnalytics } = await import('./v3-analytics');
    syncProductAnalytics(id, null, '/en/zh/explore');
    syncProductAnalytics(id, { ...yes, analytics: false }, '/en/zh/watch/secret');
    expect(document.querySelector('#lp-v3-google-tag')).toBeNull();
    expect(Reflect.get(window, 'dataLayer')).toBeUndefined();
  });
  it('uses only safe page metadata and suppresses duplicates, blocks and revokes', async () => {
    const { syncProductAnalytics } = await import('./v3-analytics');
    // jsdom has no resource loading: spy and hold all insertions, never contact Google.
    const append = vi.spyOn(document.head, 'appendChild');
    syncProductAnalytics(id, yes, '/en/zh/explore?secret=example%40invalid.test');
    const layer = Reflect.get(window, 'dataLayer') as IArguments[];
    const count = () => layer.filter((entry) => entry[0] === 'event').length;
    expect(count()).toBe(1);
    expect(JSON.stringify(layer)).not.toContain('example%40invalid.test');
    expect(append).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLScriptElement>('#lp-v3-google-tag')?.referrerPolicy).toBe('no-referrer');
    syncProductAnalytics(id, yes, '/en/zh/explore');
    expect(count()).toBe(1);
    syncProductAnalytics(id, yes, '/en/zh/watch/private-title');
    expect(count()).toBe(2);
    syncProductAnalytics(id, yes, '/auth/callback');
    expect(Reflect.get(window, 'ga-disable-' + id)).toBe(true);
    syncProductAnalytics(id, yes, '/en/zh/watch/another-title');
    expect(Reflect.get(window, 'ga-disable-' + id)).toBe(false);
    expect(count()).toBe(3);
    syncProductAnalytics(id, { ...yes, analytics: false }, '/en/zh/explore');
    expect(Reflect.get(window, 'ga-disable-' + id)).toBe(true);
    expect(count()).toBe(3);
    append.mockRestore();
  });
});
