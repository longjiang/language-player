import { afterEach, describe, expect, it } from 'vitest';
import { localeDisplayName } from './language-data';

/**
 * SPEC-140 — card and filter-menu labels need the *content* locale tag, not a
 * plain language code: `es-419` must read "Latin American Spanish", and
 * `zh-Hant` "Traditional Chinese". The helper prefers Intl.DisplayNames and
 * falls back to the app's `lang.*` keys (which include those variants).
 */

/** A `t` that only knows the keys it is given, like the real one. */
function makeT(entries: Record<string, string>) {
  return (key: string) => entries[key] ?? key;
}

// `Intl` is declared readonly by the lib types but is writable at runtime;
// cast once so the fallback path can be exercised deterministically.
const IntlMutable = Intl as unknown as { DisplayNames: unknown };
const RealDisplayNames = IntlMutable.DisplayNames;

/** Simulate a runtime without `Intl.DisplayNames` (the fallback path). */
function withoutIntlDisplayNames() {
  IntlMutable.DisplayNames = function () {
    throw new Error('Intl.DisplayNames unavailable');
  };
}

afterEach(() => {
  IntlMutable.DisplayNames = RealDisplayNames;
});

describe('localeDisplayName', () => {
  it('returns an empty string for a missing tag', () => {
    expect(localeDisplayName('', 'en', makeT({}))).toBe('');
    expect(localeDisplayName('   ', 'en', makeT({}))).toBe('');
  });

  it('uses Intl display names for a resolvable tag', () => {
    // Full-ICU Node (the project requires Node 20+) resolves the region form.
    expect(localeDisplayName('es-419', 'en', makeT({}))).toContain('Spanish');
    expect(localeDisplayName('zh-Hant', 'en', makeT({}))).toContain('Chinese');
  });

  it('trims the tag before resolving', () => {
    expect(localeDisplayName('  pt-BR  ', 'en', makeT({}))).toContain('Portuguese');
  });

  it('prefers the exact variant key, then the base language key', () => {
    withoutIntlDisplayNames();
    const exact = makeT({ 'lang.zz-ZZ': 'Zed (Zedland)', 'lang.zz': 'Zed' });
    expect(localeDisplayName('zz-ZZ', 'en', exact)).toBe('Zed (Zedland)');

    const base = makeT({ 'lang.zz': 'Zed' });
    expect(localeDisplayName('zz-ZZ', 'en', base)).toBe('Zed');
  });

  it('returns the raw tag when neither Intl nor the keys resolve it', () => {
    withoutIntlDisplayNames();
    expect(localeDisplayName('zz-ZZ', 'en', makeT({}))).toBe('zz-ZZ');
  });
});
