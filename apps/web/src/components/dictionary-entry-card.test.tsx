// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { DictionaryEntry } from '@langplayer/shared';

// The card pulls its language, saved-words, SRS and i18n state from providers.
// Only the language pair matters here: a French L2 inside a zh-Hans L1 is the
// configuration that used to misplace the French nasal tilde (SPEC-080
// Rule 10), because the untagged phonetic span inherited PingFang SC.
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'zh-Hans', direction: 'ltr' },
    l2: { code: 'fr', direction: 'ltr' },
  }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ getSavedWords: () => [] }),
}));
vi.mock('@/hooks/use-srs', () => ({ useSrs: () => ({ getCard: () => null }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-script-preference', () => ({
  useScriptPreference: () => ({
    useTraditional: false,
    apply: (head: string) => ({ head, alternate: null }),
    getAlternateScript: () => null,
  }),
}));
vi.mock('./speak-button', () => ({ SpeakButton: () => null }));
vi.mock('./save-button', () => ({ SaveButton: () => null }));
vi.mock('@/components/rare-glyph-text', () => ({
  RareGlyphText: ({ text }: { text: string }) => <>{text}</>,
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <>{text}</>,
}));

import { DictionaryEntryCard } from './dictionary-entry-card';

/** The live entry from `/dictionary/lookup {text:"froissement", l2:"fr"}`. */
const FROISSEMENT = {
  id: 'w1063227817',
  head: 'froissement',
  alternate: null,
  pronunciation: 'fʁwas.mɑ̃, fʁwɑs.mɑ̃',
  definitions: ['rustle, rustling'],
  part_of_speech: 'noun',
  levels: null,
  dictionary: { id: 'wiktionary', name: 'Wiktionary', version: '2021' },
  phonetic_detail: { ipa: 'fʁwas.mɑ̃, fʁwɑs.mɑ̃' },
} as unknown as DictionaryEntry;

/**
 * Every phonetic reading must land on the L2 font stack (SPEC-080 Rule 10).
 *
 * `ɑ` + U+0303 is the shape that exposed the bug: Unicode has no precomposed
 * `ɑ̃`, so the tilde is a combining mark, and a CJK UI face (PingFang SC) has
 * it only as a *spacing* glyph with no mark anchor — the browser then draws
 * the tilde after the vowel instead of over it. The tag is what routes the
 * span to `--lp-font-latin` (Inter), whose tilde is a real zero-width mark.
 */
describe('DictionaryEntryCard phonetic row', () => {
  it('tags the compact (popup) pronunciation with the L2 lang and LTR direction', () => {
    const { getByText } = render(
      <DictionaryEntryCard entry={FROISSEMENT} variant="compact" l1Code="zh-Hans" l2Code="fr" />,
    );

    const span = getByText('[fʁwas.mɑ̃, fʁwɑs.mɑ̃]');
    expect(span.tagName).toBe('SPAN');
    expect(span.getAttribute('lang')).toBe('fr');
    expect(span.getAttribute('dir')).toBe('ltr');
  });

  it('tags the full-variant pronunciation with the L2 lang and LTR direction', () => {
    const { getByText } = render(
      <DictionaryEntryCard entry={FROISSEMENT} variant="full" l1Code="zh-Hans" l2Code="fr" />,
    );

    const span = getByText('[fʁwas.mɑ̃, fʁwɑs.mɑ̃]');
    expect(span.getAttribute('lang')).toBe('fr');
    expect(span.getAttribute('dir')).toBe('ltr');
  });
});
