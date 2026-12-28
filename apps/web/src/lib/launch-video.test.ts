import { SUPPORTED_L1S } from '@langplayer/shared';
import { describe, expect, it } from 'vitest';
import { launchClock, launchManifest, launchVideoURL, launchVtt, resolveLaunchVideo, validLaunchEntry } from './launch-video';

describe('SPEC-159 launch movie manifest', () => {
  const en = launchManifest.entries.find((entry) => entry.locale === 'en')!;
  const zh = launchManifest.entries.find((entry) => entry.locale === 'zh-Hans')!;
  it('contains unique, exact-locale, bounded entries with well-formed timed captions', () => {
    expect(en).toBeDefined();
    expect(zh).toBeDefined();
    expect(new Set(launchManifest.entries.map((entry) => entry.locale))).toEqual(new Set(SUPPORTED_L1S));
    for (const entry of launchManifest.entries) {
      expect(validLaunchEntry(entry), entry.locale).toBe(true);
      expect(launchVtt(entry)).toMatch(/^WEBVTT\n\n\d{2}:\d{2}:\d{2}\.\d{3} --> /);
      expect(launchVideoURL(entry, 'normal')).toMatch(new RegExp(entry.locale + '-720\\.mp4$'));
      expect(launchVideoURL(entry, 'low')).toMatch(new RegExp(entry.locale + '-540\\.mp4$'));
    }
  });

  it('uses exact, explicit shared script fallback, then English, without inventing an unavailable dub', () => {
    expect(resolveLaunchVideo('zh-Hant', null, [en, zh])).toBe(zh);
    expect(resolveLaunchVideo('de', null, [en, zh])).toBe(en);
    expect(resolveLaunchVideo('de', null, [])).toBeUndefined();
    expect(resolveLaunchVideo('zh-Hans', 'en', [en, zh])).toBe(en);
    expect(resolveLaunchVideo('en', 'ru', [en, zh])).toBe(en);
    for (const entry of launchManifest.entries) expect(resolveLaunchVideo(entry.locale, null)).toBe(entry);
  });

  it('formats chapter and caption clocks', () => {
    expect(launchClock(22765)).toBe('0:22');
    expect(launchClock(65000)).toBe('1:05');
    expect(launchVtt({ ...en, transcript: [{ startMs: 1023, endMs: 2876, text: '<literal> & text' }] }))
      .toContain('00:00:01.023 --> 00:00:02.876\n&lt;literal> &amp; text');
  });
});
