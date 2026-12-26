// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { md5 } from '@langplayer/utils';
import WebReaderPage from './page';

const language = vi.hoisted(() => ({ code: "es" }));
const settings = vi.hoisted(() => ({ translation: false,owner:'fixture-owner' as string|null }));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=>settings.owner}));
vi.mock('@/lib/auth-tokens',async(importOriginal)=>({...await importOriginal<typeof import('@/lib/auth-tokens')>(),getTranslationOwner:()=>settings.owner}));
const { send, replace, push, translateTextsKeyed } = vi.hoisted(() => ({
  send: vi.fn(), replace: vi.fn(), push: vi.fn(), translateTextsKeyed: vi.fn(),
}));
const readerParams = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }), usePathname: () => '/en/es/web-reader',
  useSearchParams: () => new URLSearchParams(readerParams.value),
}));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: send }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: language.code } }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/promo/promo-banner', () => ({ PromoBanner: () => null }));
vi.mock('@/components/ui/sidebar', () => ({ Sidebar: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    tokenizedText: { zoom: 100, leading: 1.625 },
    getL2: () => ({ display: { translation: settings.translation } }),
  }),
}));
vi.mock('@/providers/reader-chrome-provider', () => ({
  ReaderChromeProvider: ({ children }: { children: React.ReactNode }) => children,
  useReaderChrome: () => ({ setImmersed: vi.fn(), registerCloseReader: vi.fn() }),
}));
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="app-header" /> }));
vi.mock('@/components/reader/reader-panel', () => ({
  ReaderPanel: ({ text, onOpenHistory, onImageClick }: {
    text: string;
    onOpenHistory?: () => void;
    onImageClick?: (image: { url: string; alt?: string; link?: string }) => void;
  }) => (
    <article>
      {text}
      <button type="button" aria-label="Open history" onClick={onOpenHistory}>History</button>
      <button
        type="button"
        aria-label="Tap image"
        onClick={() => onImageClick?.({
          url: 'https://example.org/pic.jpg',
          alt: 'Pic',
          link: 'https://example.org/linked-page',
        })}
      >
        Image
      </button>
    </article>
  ),
}));
vi.mock('@/lib/translate', () => ({ translateTextsKeyed }));
vi.mock('@/lib/parse-markdown', () => ({ parseMarkdown: () => [] }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
  readerParams.value = '';
  settings.translation = false;settings.owner='fixture-owner';
  window.history.replaceState({}, '', '/');
});

async function renderSeededReader() {
  readerParams.value = 'url=' + encodeURIComponent('https://example.org/article');
  window.history.replaceState({}, '', '/en/es/web-reader?url=' + encodeURIComponent('https://example.org/article'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response('# Seed article\n\nBody', {
    status: 200,
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  })));
  const view = render(<WebReaderPage />);
  await screen.findAllByText(/Seed article/);
  return view;
}

async function openSeededHistory() {
  await renderSeededReader();
  fireEvent.click(screen.getByRole('button', { name: 'Open history' }));
}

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
  expect(fetchPage).toHaveBeenCalledTimes(1); // leading result preflight
  fireEvent.click(card);
  expect(await screen.findByText('Texto del artículo')).toBeTruthy();
  expect(window.location.search).toBe('?url=' + encodeURIComponent(url));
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

it('switches visited lists without showing the old untagged pool', async () => {
  const seed = (key: string, title: string) => localStorage.setItem(key, JSON.stringify([
    { url: 'https://example.org/', title, visitedAt: 1 },
  ]));
  seed('lp:web-reader:visited-sites:v1', 'Legacy');
  seed('lp:web-reader:visited-sites:v2:es', 'Español');
  seed('lp:web-reader:visited-sites:v2:ja', '日本語');
  const view = await renderSeededReader();
  fireEvent.click(screen.getByRole('button', { name: 'Open history' }));
  expect(screen.getByText('Español')).toBeTruthy();
  expect(screen.queryByText('Legacy')).toBeNull();
  language.code = 'ja';
  view.rerender(<WebReaderPage />);
  expect(screen.queryByText('Español')).toBeNull();
  expect(screen.getByText('日本語')).toBeTruthy();
  language.code = 'es';
});

it('asks whether to clear history for this language or all languages with history', async () => {
  const seed = (key: string, title: string) => localStorage.setItem(key, JSON.stringify([
    { url: 'https://example.org/' + title, title, visitedAt: 1 },
  ]));
  seed('lp:web-reader:visited-sites:v1', 'Legacy');
  seed('lp:web-reader:visited-sites:v2:es', 'Español');
  seed('lp:web-reader:visited-sites:v2:ja', '日本語');
  await openSeededHistory();
  fireEvent.click(screen.getByRole('button', { name: 'action.clear' }));
  expect(screen.getByText('msg.clear_history_prompt')).toBeTruthy();
  fireEvent.click(screen.getByText('action.clear_this_language'));
  expect(JSON.parse(localStorage.getItem('lp:web-reader:visited-sites:v2:es') ?? '[]')).toEqual([]);
  expect(JSON.parse(localStorage.getItem('lp:web-reader:visited-sites:v2:ja') ?? '[]')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'action.clear' }));
  fireEvent.click(screen.getByText('action.clear_all_languages'));
  expect(localStorage.getItem('lp:web-reader:visited-sites:v2:es')).toBeNull();
  expect(localStorage.getItem('lp:web-reader:visited-sites:v2:ja')).toBeNull();
  expect(localStorage.getItem('lp:web-reader:visited-sites:v1')).not.toBeNull();
});

it('preserves the search across browser back and forward between home and a result', async () => {
  const resultUrl = 'https://example.org/olympics';
  send.mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ results: [{ url: resultUrl, site: 'example.org', title: 'Olympics article' }] }),
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('# Olympics article\n\nBody', {
    status: 200,
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  })));
  render(<WebReaderPage />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'olympics' } });
  fireEvent.click(screen.getByText('action.search'));
  const card = await screen.findByRole('button', { name: /example.org Olympics article/ });
  fireEvent.click(card);
  await screen.findAllByText(/Olympics article/);
  expect(window.location.search).toContain(encodeURIComponent(resultUrl));

  window.history.back();
  await waitFor(() => expect(window.location.search).toBe(''));
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveProperty('value', 'olympics'));
  expect(screen.getByText('Olympics article')).toBeTruthy();
  expect(screen.queryByText('title.recent_searches')).toBeNull();
  expect(screen.queryByText('title.visited_sites')).toBeNull();

  window.history.forward();
  await waitFor(() => expect(window.location.search).toContain(encodeURIComponent(resultUrl)));
  expect((await screen.findAllByText(/Body/)).length).toBeGreaterThan(0);
});

it('has a clear control inside the search field and clears the searched state', async () => {
  send.mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: [] }) });
  render(<WebReaderPage />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'sol' } });
  const clear = screen.getByRole('button', { name: 'action.clear' });
  expect(input.parentElement?.contains(clear)).toBe(true);
  fireEvent.click(clear);
  expect(input).toHaveProperty('value', '');
});

it('shows recent searches and clears only that list', async () => {
  localStorage.setItem('lp:web-reader:recent-searches:v1:es', JSON.stringify(['sol', 'luna']));
  render(<WebReaderPage />);
  expect(await screen.findByText('title.recent_searches')).toBeTruthy();
  expect(screen.getByText('sol')).toBeTruthy();
  expect(screen.getByText('luna')).toBeTruthy();
  fireEvent.click(screen.getByText('action.clear_recent_searches'));
  expect(localStorage.getItem('lp:web-reader:recent-searches:v1:es')).toBe('[]');
  expect(screen.queryByText('title.recent_searches')).toBeNull();
});

it('labels visited results without dimming or blocking them', async () => {
  const visitedUrl = 'https://example.org/visited';
  const freshUrl = 'https://example.org/fresh';
  localStorage.setItem('lp:web-reader:visited-sites:v2:es', JSON.stringify([
    { url: visitedUrl, title: 'Visited', visitedAt: 1 },
  ]));
  send.mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ results: [
      { url: visitedUrl, site: 'example.org', title: 'Visited article' },
      { url: freshUrl, site: 'example.org', title: 'Fresh article' },
    ] }),
  });
  render(<WebReaderPage />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'news' } });
  fireEvent.click(screen.getByText('action.search'));
  const visited = await screen.findByRole('button', { name: /example.org.*Visited article/ });
  const fresh = await screen.findByRole('button', { name: /example.org Fresh article/ });
  expect(visited.textContent).toContain('msg.reader_result_visited');
  expect(visited.className).not.toContain('opacity-60');
  expect(fresh.className).not.toContain('opacity-60');
});

it('lazily translates visited-site titles underneath when translation is enabled', async () => {
  localStorage.setItem('lp:web-reader:visited-sites:v2:es', JSON.stringify([
    { url: 'https://example.org/hola', title: 'Hola mundo', visitedAt: 1 },
  ]));
  settings.translation = true;
  translateTextsKeyed.mockImplementation(async (texts: string[]) => ({
    keys: texts.map(md5),
    byKey: Object.fromEntries(texts.map(text => [md5(text), `TR:${text}`])),
  }));
  render(<WebReaderPage />);
  expect(await screen.findByText('TR:Hola mundo')).toBeTruthy();
  expect(translateTextsKeyed).toHaveBeenCalledWith(['Hola mundo'], 'en', 'es','fixture-owner',expect.anything(),'ui-label');
});

it('offers follow-link and image-reader actions when an image is tapped', async () => {
  await renderSeededReader();
  fireEvent.click(await screen.findByRole('button', { name: 'Tap image' }));
  const follow = await screen.findByRole('button', { name: 'action.follow_link' });
  const openImage = screen.getByRole('button', { name: 'action.open_in_image_reader' });
  expect(follow).toBeTruthy();
  expect(openImage).toBeTruthy();
  fireEvent.click(openImage);
  expect(push).toHaveBeenCalledWith(
    '/en/es/image-reader?url=' + encodeURIComponent('https://example.org/pic.jpg'),
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Tap image' }));
  fireEvent.click(await screen.findByRole('button', { name: 'action.follow_link' }));
  await waitFor(() => expect(window.location.search).toContain(encodeURIComponent('https://example.org/linked-page')));
});

it('opens the reading interface with a cancellable spinner before a page load finishes', async () => {
  const url = 'https://example.org/slow';
  send.mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ results: [{ url, site: 'example.org', title: 'Slow article' }] }),
  });
  let resolveFetch!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolveFetch = resolve; }))
    .mockResolvedValueOnce(new Response('Unavailable', { status: 503 }))); // inconclusive preflight
  render(<WebReaderPage />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'slow' } });
  fireEvent.click(screen.getByText('action.search'));
  fireEvent.click(await screen.findByRole('button', { name: /example.org Slow article/ }));

  expect(await screen.findByRole('button', { name: 'action.close' })).toBeTruthy();
  expect(screen.getByLabelText('msg.loading')).toBeTruthy();
  expect(screen.queryByRole('searchbox')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
  await waitFor(() => expect(window.location.search).toBe(''));
  expect(await screen.findByRole('searchbox')).toBeTruthy();

  resolveFetch(new Response('Late article body', { headers: { 'Content-Type': 'text/markdown' } }));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByText(/Late article body/)).toBeNull();
});

it('reveals ranked cards in ten-card batches without additional search requests', async () => {
  const results = Array.from({ length: 23 }, (_, i) => ({
    url: `https://example.org/result-${i + 1}`, site: 'example.org', title: `Result ${i + 1}`, snippet: 'Snippet',
  }));
  send.mockImplementation(async () => Response.json({ results }));
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Article', { headers: { 'Content-Type': 'text/markdown' } })));
  render(<WebReaderPage />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'el sol' } });
  fireEvent.click(screen.getByText('action.search'));
  await screen.findByText('Result 10');
  expect(screen.queryByText('Result 11')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'action.load_more' }));
  expect(screen.getByText('Result 20')).toBeTruthy();
  expect(screen.queryByText('Result 21')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'action.load_more' }));
  expect(screen.getByText('Result 23')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'action.load_more' })).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0]![1]!.body)).toEqual({ query: 'el sol', l2: 'es', limit: 50 });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'new query' } });
  fireEvent.click(screen.getByText('action.search'));
  await screen.findByText('Result 10');
  expect(screen.queryByText('Result 11')).toBeNull();
});

it('automatically reveals another batch while translating only viewport titles', async () => {
  settings.translation = true;
  translateTextsKeyed.mockImplementation(async (texts: string[]) => ({
    keys: texts.map(md5), byKey: Object.fromEntries(texts.map(text => [md5(text), `TR:${text}`])),
  }));
  const observers: { callback: IntersectionObserverCallback; nodes: Element[] }[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    private record: typeof observers[number];
    constructor(callback: IntersectionObserverCallback) {
      this.record = { callback, nodes: [] }; observers.push(this.record);
    }
    observe(node: Element) { this.record.nodes.push(node); }
    disconnect() {}
  });
  const results = Array.from({ length: 25 }, (_, i) => ({
    url: `https://example.org/automatic-${i + 1}`, site: 'example.org', title: `Automatic ${i + 1}`, snippet: '',
  }));
  send.mockImplementation(async () => Response.json({ results }));
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Article', { headers: { 'Content-Type': 'text/markdown' } })));
  render(<WebReaderPage />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'topic' } });
  fireEvent.click(screen.getByText('action.search'));
  await screen.findByText('Automatic 10');
  expect(translateTextsKeyed).not.toHaveBeenCalled();
  const first = screen.getByText('Automatic 1').closest('li')!;
  const viewport = observers.find(o => o.nodes.includes(first))!;
  act(() => viewport.callback([{ target: first, isIntersecting: true, intersectionRatio: 1 } as unknown as IntersectionObserverEntry], {} as IntersectionObserver));
  expect(await screen.findByText('TR:Automatic 1')).toBeTruthy();
  expect(translateTextsKeyed).toHaveBeenCalledWith(['Automatic 1'], 'en', 'es','fixture-owner',expect.anything(),'ui-label');
  const sentinel = screen.getByRole('button', { name: 'action.load_more' });
  const observer = observers.find(o => o.nodes.includes(sentinel))!;
  expect(observer).toBeTruthy();
  act(() => observer.callback([{ target: sentinel, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver));
  expect(await screen.findByText('Automatic 20')).toBeTruthy();
  expect(screen.queryByText('Automatic 21')).toBeNull();
  expect(translateTextsKeyed).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

it('guest does not translate even when the persisted translation setting is on',async()=>{
  settings.owner=null;settings.translation=true;
  localStorage.setItem('lp:web-reader:visited-sites:v2:es',JSON.stringify([{url:'https://example.org/guest',title:'Guest source',visitedAt:1}]));
  render(<WebReaderPage/>);
  expect(await screen.findByText('Guest source')).toBeTruthy();
  await act(async()=>{await Promise.resolve();});
  expect(translateTextsKeyed).not.toHaveBeenCalled();
});

it('hidden browser tab delays dynamic titles until visible',async()=>{
 const prior=Object.getOwnPropertyDescriptor(document,'visibilityState');
 try{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
  settings.translation=true;
  localStorage.setItem('lp:web-reader:visited-sites:v2:es',JSON.stringify([{url:'https://example.org/hidden',title:'Hidden title',visitedAt:1}]));
  translateTextsKeyed.mockImplementation(async(texts:string[])=>({keys:texts.map(md5),byKey:Object.fromEntries(texts.map(x=>[md5(x),'TR:'+x]))}));
  render(<WebReaderPage/>);expect(await screen.findByText('Hidden title')).toBeTruthy();
  await act(async()=>{await Promise.resolve();});expect(translateTextsKeyed).not.toHaveBeenCalled();
  act(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
  expect(await screen.findByText('TR:Hidden title')).toBeTruthy();
 }finally{if(prior)Object.defineProperty(document,'visibilityState',prior);else Reflect.deleteProperty(document,'visibilityState');}
});
