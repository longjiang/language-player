// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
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
// Saved words drive the SRS dot: the card only asks for a status when the
// entry is in the user's saved list.
let savedWordIds: string[] = [];
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({
    getSavedWords: () => savedWordIds.map((id) => ({ id, forms: ['x'] })),
  }),
}));
const useSrsMock = vi.fn(() => ({ getCard: () => null }));
vi.mock('@/providers/srs-provider', () => ({ useSrs: () => useSrsMock() }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-script-preference', () => ({
  useScriptPreference: () => ({
    useTraditional: false,
    apply: (head: string) => ({ head, alternate: null }),
    getAlternateScript: () => null,
  }),
}));
vi.mock('./speak-button', () => ({ SpeakButton: () => null }));
vi.mock('./save-button', () => ({ SaveButton: ({size}:{size:string}) => <button data-testid="card-bookmark" data-size={size}>Bookmark</button> }));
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
 * Every phonetic reading must be tagged (SPEC-080 Rule 10) *and* typeset with
 * the phonetic face (SPEC-131 / ADR-0059).
 *
 * Two separate defects meet on this span. `ɑ` + U+0303 has no precomposed form,
 * so the tilde is a combining mark; a CJK UI face (PingFang SC) holds it only
 * as a *spacing* glyph with no anchor, drawing it after the vowel — fixed by
 * the tag. And the tag alone lands on Inter, which has no anchor at all for
 * `ɔ`/`œ`, so `kɔ.lɔ̃b` stayed broken — fixed by the `font-ipa` class.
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
    expect(span.className).toContain('font-ipa');
    expect(span.className).not.toContain('font-ipa-tail');
  });

  it('tags the full-variant pronunciation with the L2 lang and LTR direction', () => {
    const { getByText } = render(
      <DictionaryEntryCard entry={FROISSEMENT} variant="full" l1Code="zh-Hans" l2Code="fr" />,
    );

    const span = getByText('[fʁwas.mɑ̃, fʁwɑs.mɑ̃]');
    expect(span.getAttribute('lang')).toBe('fr');
    expect(span.getAttribute('dir')).toBe('ltr');
    expect(span.className).toContain('font-ipa');
  });

  it('does not mount the SRS hook when the container supplies the status', () => {
    // A list page can resolve the status once from the shared SRS store
    // (ADR-0064) and pass it down instead of subscribing each card.
    savedWordIds = [FROISSEMENT.id];
    useSrsMock.mockClear();
    const { rerender } = render(
      <DictionaryEntryCard
        entry={FROISSEMENT}
        variant="compact"
        l1Code="zh-Hans"
        l2Code="fr"
        srsStatus="review"
      />,
    );
    expect(useSrsMock).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-label="msg.srs_status_review"]')).not.toBeNull();

    // Without the prop the card still falls back to the hook.
    rerender(
      <DictionaryEntryCard entry={FROISSEMENT} variant="compact" l1Code="zh-Hans" l2Code="fr" />,
    );
    expect(useSrsMock).toHaveBeenCalled();
  });

  it('does not render a duplicate SRS dot in the merged body', () => {
    savedWordIds = [FROISSEMENT.id];
    useSrsMock.mockClear();
    const view = render(<DictionaryEntryCard entry={FROISSEMENT} popup mergedPopupHeader l2Code="fr" srsStatus="review" />);
    expect(view.queryByLabelText('msg.srs_status_review')).toBeNull();
    expect(useSrsMock).not.toHaveBeenCalled();
  });

  it('keeps a kana reading on its script stack and only appends the IPA face', () => {
    // A Latin-only face has no kana, so ja readings take the tail class instead
    // (SPEC-131 R3). This is the other half of the isLatinPhonetic() decision.
    const { getByText } = render(
      <DictionaryEntryCard
        entry={FROISSEMENT}
        variant="compact"
        l1Code="zh-Hans"
        l2Code="ja"
        pronunciation="[のこりꜜ, nokorí]③"
      />,
    );

    const span = getByText('[のこりꜜ, nokorí]③');
    expect(span.className).toContain('font-ipa-tail');
    expect(span.className).not.toContain('font-ipa ');
  });
});

describe('compact lookup layout', () => {
  const entry = { ...FROISSEMENT, definitions: ['rustle', 'crinkle', 'crumple', 'scrunch'] };

  it('keeps the localized POS, numbered meanings and their wider spacing in one flow', () => {
    const view = render(<DictionaryEntryCard entry={entry} popup />);
    const row = view.container.querySelector('em')?.parentElement;
    expect(row?.textContent).toBe(
      'pos.inline_noun\u00a01\u00a0rustle\u20022\u00a0crinkle\u20023\u00a0crumple\u20024\u00a0scrunch',
    );
    expect(Array.from(row?.querySelectorAll('strong') ?? [], node => node.textContent?.trim())).toEqual(['1', '2', '3', '4']);
  });

  it('does not repeat the headword or inner border in the merged layout', () => {
    const view = render(<DictionaryEntryCard entry={entry} popup mergedPopupHeader />);
    expect(view.queryByText(entry.head)).toBeNull();
    expect(view.container.firstElementChild?.className).not.toContain('border');
    expect(view.container.querySelector('em')?.parentElement?.textContent).toContain('rustle');
  });
});

describe('DictionaryEntryCard detail definition disclosure', () => {
  const PASAR = { ...FROISSEMENT, id: 'test-pasar', head: 'pasar', definitions: [
    'to pass, to hand, to slip', 'to happen', 'to pass, to get past, to go past, to go by, to go over, to get through',
    'to spend time', 'to enter a room', 'to go too far, exaggerate', ...Array.from({ length: 15 }, (_, i) => `Additional meaning ${i + 7}`),
  ] } as DictionaryEntry;

  it('initially fits five complete meanings above the tabs, with all 21 available on demand', () => {
    const view = render(<DictionaryEntryCard entry={PASAR} variant="full" collapsibleDefinitions l1Code="en" l2Code="es" />);
    expect(view.getAllByRole('listitem')).toHaveLength(5);
    expect(view.getByText('to enter a room')).toBeTruthy();
    expect(view.queryByText('to go too far, exaggerate')).toBeNull();
    const show = view.getByRole('button', { name: 'action.show_more (16)' });
    expect(show.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(show);
    expect(view.getAllByRole('listitem')).toHaveLength(21);
    expect(view.getByText('Additional meaning 21')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'action.show_less' }));
    expect(view.getAllByRole('listitem')).toHaveLength(5);
  });

  it('keeps short entries complete and preserves full review cards when the detail-only option is absent', () => {
    const view = render(<DictionaryEntryCard entry={FROISSEMENT} variant="full" collapsibleDefinitions />);
    expect(view.getAllByRole('listitem')).toHaveLength(1);
    expect(view.queryByRole('button', { name: /action.show_more/ })).toBeNull();
    view.rerender(<DictionaryEntryCard entry={PASAR} variant="full" />);
    expect(view.getAllByRole('listitem')).toHaveLength(21);
    expect(view.queryByRole('button', { name: /action.show_more/ })).toBeNull();
  });
});

it('puts the standalone full dictionary bookmark and review dot on the headword row, without source/image footer',()=>{
 savedWordIds=[FROISSEMENT.id];
 const v=render(<DictionaryEntryCard entry={FROISSEMENT} variant="full" l2Code="fr" srsStatus="review" saveContext={{form:'froissement',text:'Example'}}/>);
 const head=v.getByRole('heading',{name:'froissement'});
 const bookmark=v.getByTestId('card-bookmark');
 const status=v.getByLabelText('msg.srs_status_review');
 expect(bookmark.getAttribute('data-size')).toBe('popup-icon');
 const row=head.parentElement?.parentElement;
 expect(row?.className).toContain('items-center');
 expect(row?.contains(bookmark)).toBe(true);
 expect(row?.contains(status)).toBe(true);
 expect(v.queryByText('Wiktionary')).toBeNull();
 expect(v.queryByText('external.bing_images')).toBeNull();
 expect(v.queryByText('external.google_images')).toBeNull();
 savedWordIds=[];
});

it('uses the saved grid layout with top-right icon bookmark, protected single-line pronunciation and no footer',()=>{
  savedWordIds=[FROISSEMENT.id];
  const v=render(<DictionaryEntryCard entry={FROISSEMENT} variant="compact" savedGrid l2Code="fr" srsStatus="review" saveContext={{form:'froissement',text:'Example'}}/>);
  const head=v.getByText('froissement'),bookmark=v.getByTestId('card-bookmark'),status=v.getByLabelText('msg.srs_status_review');
  expect(bookmark.getAttribute('data-size')).toBe('popup-icon');
  expect(head.parentElement?.parentElement?.contains(bookmark)).toBe(true);
  expect(head.parentElement?.parentElement?.contains(status)).toBe(true);
  expect(v.getByText('[fʁwas.mɑ̃, fʁwɑs.mɑ̃]').className).toContain('truncate');
  expect(v.container.firstElementChild?.className).toContain('flex-1');
  expect(v.container.querySelector('.line-clamp-3')).not.toBeNull();
  expect(v.queryByText('external.bing_images')).toBeNull();
  expect(v.queryByText('Wiktionary')).toBeNull();
  savedWordIds=[];
});
