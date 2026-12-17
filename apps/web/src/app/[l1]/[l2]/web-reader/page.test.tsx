// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import WebReaderPage from './page';

const language = vi.hoisted(() => ({ code: "es" }));
const { send, replace } = vi.hoisted(() => ({ send: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }), usePathname: () => '/en/es/web-reader', useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: send }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: language.code } }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/promo/promo-banner', () => ({ PromoBanner: () => null }));
vi.mock('@/components/ui/sidebar', () => ({ Sidebar: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/reader/reader-panel', () => ({ ReaderPanel: ({ text }: { text: string }) => <article>{text}</article> }));
vi.mock('@/lib/translate', () => ({}));
vi.mock('@/lib/parse-markdown', () => ({ parseMarkdown: () => [] }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

it('shows ranked cards and opens a selected URL in the reader', async () => {
  const url = 'https://example.org/sol';
  send.mockResolvedValue({ ok: true, status: 200, json: async () => ({
    results: [{ url, site: 'example.org', title: 'El sol', snippet: 'Una estrella', thumbnail: 'https://example.org/a.jpg' }],
  }) });
  const fetchPage = vi.fn(async () => new Response('Texto del artículo', { headers: { 'Content-Type': 'text/markdown' } }));
  vi.stubGlobal('fetch', fetchPage);
  render(<WebReaderPage />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'el sol' } });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('action.search'));
  const card = await screen.findByRole('button', { name: /example.org El sol Una estrella/ });
  expect(card.querySelectorAll('img')).toHaveLength(2);
  expect(fetchPage).not.toHaveBeenCalled();
  fireEvent.click(card);
  expect(await screen.findByText('Texto del artículo')).toBeTruthy();
  expect(replace).toHaveBeenCalledWith('/en/es/web-reader?url=' + encodeURIComponent(url), { scroll: false });
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps a newer search visible when an older query finishes last', async () => {
  let resolveFirst!: (response: Response) => void;
  send.mockReturnValueOnce(new Promise<Response>(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce(Response.json({ results: [] }));
  render(<WebReaderPage />);
  const input = screen.getByRole('searchbox');
  for (const value of ['primero', 'segundo']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByText('action.search'));
  }
  await screen.findByText('msg.no_results');
  resolveFirst(Response.json({ results: [{ url: 'https://example.org', title: 'Old' }] }));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByText('Old')).toBeNull();
  expect(screen.getByText('msg.no_results')).toBeTruthy();
});

it('switches visited lists without showing the old untagged pool', () => {
  const seed = (key: string, title: string) => localStorage.setItem(key, JSON.stringify([
    { url: 'https://example.org/', title, visitedAt: 1 },
  ]));
  seed('lp:web-reader:visited-sites:v1', 'Legacy');
  seed('lp:web-reader:visited-sites:v2:es', 'Español');
  seed('lp:web-reader:visited-sites:v2:ja', '日本語');
  const view = render(<WebReaderPage />);
  expect(screen.getByText('Español')).toBeTruthy();
  expect(screen.queryByText('Legacy')).toBeNull();
  language.code = 'ja';
  view.rerender(<WebReaderPage />);
  expect(screen.queryByText('Español')).toBeNull();
  expect(screen.getByText('日本語')).toBeTruthy();
  language.code = 'es';
});
