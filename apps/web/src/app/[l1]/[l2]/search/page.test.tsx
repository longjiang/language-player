// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, waitFor, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SearchPage from './page';

const nav = vi.hoisted(() => ({
  params: '', replace: vi.fn(), push: vi.fn(), search: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.params),
  useRouter: () => nav,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: { term?: string }) => values?.term ?? key,
}));
vi.mock('@/components/video/video-grid', () => ({ VideoGrid: () => null }));
vi.mock('@/lib/language-data', () => ({ baseCode: String, languageName: String }));
vi.mock('@/lib/video-availability', () => ({ dropUnavailableVideos: async (rows: unknown[]) => rows }));
vi.mock('@langplayer/api-client', () => ({
  useVideos: () => ({ searchByTitle: nav.search }),
  apiClient: { get: async () => [] },
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); });
const page = () => <StrictMode><SearchPage /></StrictMode>;

it('labels displayed results with their submitted term while the next query is edited', async () => {
  nav.params = 'q=viaje';
  nav.search.mockResolvedValue([{ youtube_id: 'sample' }]);
  const view = render(page());
  await view.findByText(/msg.result_count/);
  const input = view.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'otra' } });
  expect(view.getByRole('heading', { level: 1 }).textContent).toBe('title.search');
  expect(view.getByRole('status').textContent).toContain('viaje');
  expect(nav.search).toHaveBeenCalledTimes(1);
});

it.each(['hello', '#news'])('runs the link %s once and allows explicit retries', async term => {
  nav.params = 'source=test&q=' + encodeURIComponent(term);
  nav.search.mockResolvedValue([]);
  const view = render(page());
  const input = view.getByRole('textbox') as HTMLInputElement;
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(1));
  expect(nav.search).toHaveBeenCalledWith({
    ...(term === '#news' ? { tag: 'news' } : { q: term }), l2: 'zh', limit: 50,
  });
  expect(input.value).toBe(term);
  fireEvent.submit(input.form!);
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(2));
  expect(nav.replace).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'world' } });
  fireEvent.submit(input.form!);
  expect(nav.replace).toHaveBeenCalledWith('/en/zh/search?source=test&q=world', { scroll: false });
  nav.params = 'source=test&q=world';
  view.rerender(page());
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(3));
  nav.params = 'source=test&q=' + encodeURIComponent(term);
  view.rerender(page());
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(4));
  expect(nav.replace).toHaveBeenCalledTimes(1);
});

it('ignores late failures after history changes during a search', async () => {
  let reject!: (error: Error) => void;
  nav.search.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; })).mockResolvedValue([]);
  nav.params = 'q=first';
  const view = render(page());
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(1));
  nav.params = 'q=second';
  view.rerender(page());
  await waitFor(() => expect(nav.search).toHaveBeenCalledTimes(2));
  await act(async () => reject(new Error('stale failure')));
  expect(view.queryByText('stale failure')).toBeNull();
  expect(view.getByDisplayValue('second')).toBeTruthy();
});
