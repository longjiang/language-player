// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { setLevelTestReturnTo, takeLevelTestReturnTo } from './level-test';

/**
 * The return target that links a level step (onboarding, or the prompt after
 * switching) to the end of the test: applying the level finishes the step.
 */
describe('level-test return target', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('returns the target once, then forgets it', () => {
    setLevelTestReturnTo('/zh-Hans/fr/explore');
    expect(takeLevelTestReturnTo()).toBe('/zh-Hans/fr/explore');
    expect(takeLevelTestReturnTo()).toBeUndefined();
  });

  it('returns nothing when the test was opened from the menu', () => {
    expect(takeLevelTestReturnTo()).toBeUndefined();
  });

  it('ignores a target older than the ttl', () => {
    const now = Date.parse('2026-12-05T10:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    setLevelTestReturnTo('/en/ja/explore');
    vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60 * 1000);
    expect(takeLevelTestReturnTo()).toBeUndefined();
  });

  it('survives storage that refuses writes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => setLevelTestReturnTo('/en/fr/explore')).not.toThrow();
    expect(takeLevelTestReturnTo()).toBeUndefined();
  });
});
