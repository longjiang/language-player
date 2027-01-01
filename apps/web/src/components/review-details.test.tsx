// @vitest-environment jsdom
import { render, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewPanels, type Panels } from '@/lib/review-bridge';
import { InflectionTable } from './inflection-table';
import { ExternalSearch } from './dictionary/external-search';

const pattern = vi.hoisted(() => vi.fn());
vi.mock('@langplayer/api-client', () => ({ useInflection: () => ({ pattern }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'de' }));
afterEach(cleanup);

it('publishes every row and suppresses unsupported noun conjugation', async () => {
  const panels: Panels = {};
  const rows = ['gehe', 'gehst', 'geht'].map((form, i) => ({
    table: 'present',
    field: String(i),
    form,
  }));
  pattern.mockResolvedValueOnce(rows);
  const view = (head: string, partOfSpeech: string) => (
    <ReviewPanels.Provider value={panels}>
      <InflectionTable head={head} partOfSpeech={partOfSpeech} l2Code="de" />
    </ReviewPanels.Provider>
  );
  const { rerender } = render(view('gehen', 'verb'));
  await waitFor(() => expect(panels.inflections?.state().rows).toEqual(rows));
  rerender(view('Haus', 'noun'));
  expect(panels.inflections?.state().rows).toBeNull();
  expect(pattern).toHaveBeenCalledTimes(1);
});

it('offers only HTTPS links rendered by the page', () => {
  const panels: Panels = {};
  const { container } = render(
    <ReviewPanels.Provider value={panels}>
      <ExternalSearch term="brújula" l1Code="en" l2Code="es" />
    </ReviewPanels.Provider>,
  );
  const destinations = panels.external?.state().destinations as { url: string }[];
  expect(destinations.length).toBeGreaterThan(0);
  const links = Array.from(container.querySelectorAll('a'), (a) => a.getAttribute('href'));
  for (const { url } of destinations) {
    expect(url.startsWith('https://')).toBe(true);
    expect(links).toContain(url);
  }
});

import { ScrabbleCharInput } from './review/scrabble-char-input';
it('checks actual shuffled Scrabble blocks including repeats before submitting once', () => {
  const panels: Panels = {},
    submit = vi.fn();
  render(
    <ReviewPanels.Provider value={panels}>
      <ScrabbleCharInput answer="casa" label="fixture" onSubmit={submit} />
    </ReviewPanels.Provider>,
  );
  expect((panels.scrabble?.state().blocks as string[]).sort()).toEqual(['a', 'a', 'c', 's']);
  expect(panels.scrabble?.act({ kind: 'answer', text: 'caso' })).toBe(false);
  expect(panels.scrabble?.act({ kind: 'answer', text: 'saca' })).toBe(true);
  expect(panels.scrabble?.act({ kind: 'answer', text: 'casa' })).toBe(false);
  expect(submit).toHaveBeenCalledOnce();
});
