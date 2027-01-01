// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewPanels, type Panels } from '@/lib/review-bridge';
import { Collocations } from './collocations';
import { CorpusExamples } from './examples';

vi.mock('@/hooks/use-text-scale', () => ({ useTextScale: () => 1 }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));
vi.mock('@/hooks/use-lazy-translations', () => ({ useLazyTranslations: () => ({ translations: ['Photo gallery'], containerRef: null }) }));
vi.mock('@/components/text-action-panels', () => ({ renderInlineMarkdown: (text: string) => text }));
vi.mock('@/components/tokenized-text', () => ({ TokenizedText: ({ text }: { text: string }) => <span>{text}</span> }));
vi.mock('@/components/text-action-menu', () => ({
  TextActionMenu: ({ text, children }: { text: string; children: import('react').ReactNode }) => <div data-action-text={text}><button aria-label="action.more" />{children}</div>,
}));
vi.mock('./use-corpus-fetch', () => ({ useCorpusFetch: (url: string) => ({
  loading: false, error: null, data: url.includes('/collocations') ? {
    word:'galería', gramrels: [{ name: 'modifiers', description: 'Modifiers of {word}', words: [{ word: 'fotográfica', cm: 'galería fotográfica' }] },
      { name: 'subject', description: 'Verbs with {word}', words: [{ word: 'abre', cm: 'galería abre' }] }],
  } : { word:'galería', examples: [{ l2: 'La galería abre sus puertas.', ref: 'Example corpus' }] },
}) }));
afterEach(cleanup);

it('uses flat heading-separated collocations with one explicit action menu per phrase', () => {
  render(<Collocations word="galería" l2Code="es" />);
  expect(screen.getAllByRole('button', { name: 'action.more' })).toHaveLength(2);
  expect(screen.getByText('galería fotográfica').closest('[data-action-text]')?.getAttribute('data-action-text')).toBe('galería fotográfica');
  const heading = screen.getByText('Modifiers of galería');
  expect(heading.parentElement?.className).not.toContain('rounded-lg');
  const grid = heading.closest('[data-collocation-grid]');
  expect(grid).toBeTruthy();
  expect(grid?.children).toHaveLength(2);
  expect((grid as HTMLElement).style.gridTemplateColumns).toContain('repeat(auto-fill');
  expect(screen.getByText('Photo gallery')).toBeTruthy();
});
it('includes a text action menu and retains the source for corpus examples', () => {
  render(<CorpusExamples word="galería" l2Code="es" />);
  expect(screen.getByRole('button', { name: 'action.more' })).toBeTruthy();
  expect(screen.getByText('La galería abre sus puertas.').closest('[data-action-text]')?.getAttribute('data-action-text')).toBe('La galería abre sus puertas.');
  expect(screen.getByText('Example corpus')).toBeTruthy();
});

it('retains RTL UI direction and stable independent group order', () => {
  render(<Collocations word="galería" l2Code="es" l1Code="ar" />);
  const grid = screen.getByText('Modifiers of galería').closest('[data-collocation-grid]');
  expect(grid?.getAttribute('dir')).toBe('rtl');
  expect(Array.from(grid?.children ?? []).map(child => child.querySelector('h4')?.textContent)).toEqual([
    'Modifiers of galería', 'Verbs with galería',
  ]);
});

it('shares mounted corpus rows with the paired review only for the current word', () => {
  const panels: Panels = {};
  const view = (word: string) => <ReviewPanels.Provider value={panels}>
    <CorpusExamples word={word} l2Code="es" />
    <Collocations word={word} l2Code="es" />
  </ReviewPanels.Provider>;
  const { rerender, unmount } = render(view('galería'));
  expect(panels.examples?.state().rows).toEqual([{l2:'La galería abre sus puertas.',ref:'Example corpus'}]);
  expect(panels.collocations?.state().rows).toHaveLength(2);
  rerender(view('libro'));
  expect(panels.examples?.state().rows).toBeNull();
  unmount();
  expect(panels).toEqual({});
});
