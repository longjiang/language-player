// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  status: 'authenticated' as 'authenticated' | 'unauthenticated' | 'loading',
  l2: 'es',
  pathname: '/en/es/dashboard',
  fetch: vi.fn(),
  push: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => (
    state.status === 'authenticated'
      ? { data: { user: { id: 'u1' } }, status: 'authenticated' }
      : { data: null, status: state.status }
  ),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ push: state.push }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>{children}</a>
  ),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: state.l2, name: 'Spanish' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));
vi.mock('@/lib/authenticated-fetch', () => ({
  authenticatedFetch: (...args: unknown[]) => state.fetch(...args),
}));
vi.mock('@/lib/video-service', () => ({
  youtubeThumbnail: (id: string) => `https://img.test/${id}.jpg`,
}));

import { ContinueWatchingWidget } from './continue-watching-widget';

function historyResponse(history: unknown[], status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ history }),
  });
}

const HISTORY = [
  {
    id: 1,
    youtube_id: 'newest',
    title: 'Newest lesson',
    duration: 100,
    date: '2026-12-17T10:00:00.000Z',
    last_position: 40,
  },
  {
    id: 2,
    youtube_id: 'older',
    title: 'Older lesson',
    duration: 'PT1M40S',
    date: '2026-12-16T10:00:00.000Z',
    last_position: 20,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.status = 'authenticated';
  state.l2 = 'es';
  state.pathname = '/en/es/dashboard';
  state.fetch = vi.fn();
});

afterEach(cleanup);

describe('ContinueWatchingWidget (SPEC-146)', () => {
  it('shows sign-in instead of an empty state when signed out, and fetches nothing', async () => {
    state.status = 'unauthenticated';
    render(<ContinueWatchingWidget />);
    const button = await screen.findByRole('button', { name: 'action.sign_in' });
    fireEvent.click(button);
    expect(state.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fen%2Fes%2Fdashboard');
    expect(state.fetch).not.toHaveBeenCalled();
    expect(screen.queryByText('msg.no_watch_history')).toBeNull();
  });

  it('loads a newest-first thumbnail strip with resume progress and stores resume position', async () => {
    state.fetch.mockReturnValueOnce(historyResponse(HISTORY));
    render(<ContinueWatchingWidget />);
    expect(screen.getByText('msg.loading')).toBeTruthy();

    await waitFor(() => expect(screen.getByRole('link', { name: /Newest lesson/ })).toBeTruthy());
    const links = screen.getAllByRole('link').filter((link) =>
      link.getAttribute('href')?.startsWith('/en/es/watch/'),
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/en/es/watch/newest',
      '/en/es/watch/older',
    ]);
    const first = links[0]!;
    expect(first.getAttribute('aria-label')).toContain('"pct":"40%"');
    expect(first.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');

    fireEvent.click(first);
    expect(localStorage.getItem('lp-watch-pos-newest')).toBe('40');
    expect(state.fetch.mock.calls[0]![0]).toContain('/watch-history?l2=es');
  });

  it('shows Start watching for a 404 empty history and the Explore link', async () => {
    state.fetch.mockReturnValueOnce(historyResponse([], 404));
    render(<ContinueWatchingWidget />);
    expect(await screen.findByText('msg.no_watch_history')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'action.start_watching' }).getAttribute('href'))
      .toBe('/en/es/explore');
  });

  it('shows a retryable error, distinct from empty, and recovers on retry', async () => {
    state.fetch
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(historyResponse(HISTORY));
    render(<ContinueWatchingWidget />);

    expect(await screen.findByText('dashboard.load_failed')).toBeTruthy();
    expect(screen.queryByText('msg.no_watch_history')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /Newest lesson/ })).toBeTruthy());
    expect(state.fetch).toHaveBeenCalledTimes(2);
  });

  it('ignores a late response from the previous L2 after a language change', async () => {
    let resolveEs!: (value: unknown) => void;
    const esPending = new Promise((resolve) => { resolveEs = resolve; });
    state.fetch
      .mockReturnValueOnce(esPending)
      .mockReturnValueOnce(historyResponse([
        { id: 9, youtube_id: 'fr-one', title: 'French lesson', duration: 60, date: '2026-12-17T10:00:00.000Z', last_position: 10 },
      ]));

    const { rerender } = render(<ContinueWatchingWidget />);
    state.l2 = 'fr';
    rerender(<ContinueWatchingWidget />);
    await waitFor(() => expect(screen.getByRole('link', { name: /French lesson/ })).toBeTruthy());

    resolveEs(await historyResponse(HISTORY));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole('link', { name: /French lesson/ })).toBeTruthy();
    expect(screen.queryByText('Newest lesson')).toBeNull();
  });
});
