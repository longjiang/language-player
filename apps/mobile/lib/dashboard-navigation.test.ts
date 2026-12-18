import { describe, expect, it } from 'vitest';
import { mobileRedirectTarget, mobileRouteSlugs } from './dashboard-navigation';

/**
 * SPEC-146 § Entry points and language switch — the mobile counterpart of
 * web's `pickRedirectTarget` tests. A universal page stays put for the new
 * language pair; a content-bound page falls back to the dashboard.
 */
describe('mobileRouteSlugs', () => {
  it('drops expo-router group segments', () => {
    expect(mobileRouteSlugs(['(tabs)', '(media)', 'dashboard'])).toEqual(['dashboard']);
    expect(mobileRouteSlugs(['(tabs)', '(media)'])).toEqual([]);
  });
});

describe('mobileRedirectTarget (SPEC-146)', () => {
  it('keeps universal pages for the new pair', () => {
    expect(mobileRedirectTarget(['(tabs)', '(media)', 'dashboard'])).toBe('/(tabs)/(media)/dashboard');
    expect(mobileRedirectTarget(['(tabs)', '(vocab)', 'saved-words'])).toBe('/(tabs)/(vocab)/saved-words');
    expect(mobileRedirectTarget(['(tabs)', '(vocab)', 'review'])).toBe('/(tabs)/(vocab)/review');
    expect(mobileRedirectTarget(['(tabs)', '(media)', 'live-tv'])).toBe('/(tabs)/(media)/live-tv');
    expect(mobileRedirectTarget(['(tabs)', '(media)', 'tv-shows'])).toBe('/(tabs)/(media)/tv-shows');
    expect(mobileRedirectTarget(['(tabs)', '(reading)', 'web-reader'])).toBeNull();
  });

  it('lands on Explore for the bare media tab and keeps other tab indexes', () => {
    expect(mobileRedirectTarget(['(tabs)', '(media)'])).toBe('explore');
    expect(mobileRedirectTarget(['(tabs)', '(vocab)'])).toBe('/(tabs)/(vocab)');
    expect(mobileRedirectTarget(['(tabs)', '(me)'])).toBe('/(tabs)/(me)');
  });

  it('returns null for content pages so the switcher falls back to the dashboard', () => {
    expect(mobileRedirectTarget(['(tabs)', '(media)', 'watch', '[videoId]'])).toBeNull();
    expect(mobileRedirectTarget(['(tabs)', '(vocab)', 'word', '[entryId]'])).toBeNull();
    expect(mobileRedirectTarget(['(tabs)', '(vocab)', 'ai-chat', '[conversationId]'])).toBeNull();
    expect(mobileRedirectTarget(['(tabs)', '(media)', 'tv-shows', '[id]'])).toBeNull();
    expect(mobileRedirectTarget(['(tabs)', '(me)', 'playlists', '[playlistId]'])).toBeNull();
    expect(mobileRedirectTarget(['(tabs)', '(reading)', 'epub'])).toBeNull();
  });
});
