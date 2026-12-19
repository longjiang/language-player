// @vitest-environment jsdom
/**
 * SPEC-146 — Notes dashboard widget.
 *
 * Covers: session loading → skeleton, loading → content with markdown-free
 * excerpts and note deep links, tolerant per-note detail failure, empty →
 * Start a note (reader create flow), load error → retry, create error → retry,
 * signed-out (no request), refresh keeping content, stale refresh isolation and
 * L2 switch isolation.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note, NoteListItem } from '@langplayer/shared';

const state = vi.hoisted(() => ({
  session: {
    status: 'authenticated',
    data: { user: { id: 'user-1' } },
  } as {
    status?: string;
    data?: { user?: { id?: string } } | null;
  },
  language: {
    l1: { code: 'en', direction: 'ltr' as const },
    l2: { code: 'zh', direction: 'ltr' as const },
  } as {
    l1: { code: string; direction: 'ltr' | 'rtl' };
    l2: { code: string; direction: 'ltr' | 'rtl' };
  },
  pathname: '/en/zh/dashboard',
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => state.pathname,
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: React.ReactNode;
  } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next-auth/react', () => ({ useSession: () => state.session }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => state.language }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/logger', () => ({
  log: () => {},
  logwarn: () => {},
  logerr: () => {},
}));
vi.mock('@langplayer/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => api.get(...args),
    post: (...args: unknown[]) => api.post(...args),
  },
  listAiChatConversations: vi.fn(),
}));

import { DashboardPreviewProvider } from '@/components/dashboard/offline-preview';
import { bindDashboardPreviewOwner, clearDashboardPreviews } from '@/lib/dashboard-preview-cache';
import { NotesWidget } from '@/components/dashboard/notes-widget';
import { resetDashboardCarouselMemory } from '@/components/dashboard/widget-carousel';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type ListResult = NoteListItem[] | Promise<NoteListItem[]>;

/**
 * `lists` is consumed in call order (the last entry repeats), so a test can
 * queue a rejected/pending load followed by a recovery.
 */
function mockApi({
  lists,
  bodies = {},
}: {
  lists: ListResult[];
  bodies?: Record<number, string | Error>;
}) {
  let listCall = 0;
  api.get.mockImplementation((url: string) => {
    if (url === '/user-notes') {
      const entry = lists[Math.min(listCall, lists.length - 1)]!;
      listCall += 1;
      return Promise.resolve(entry);
    }
    const match = /^\/user-notes\/(\d+)$/.exec(url);
    if (!match) return Promise.reject(new Error(`Unexpected GET ${url}`));
    const id = Number(match[1]);
    const body = bodies[id];
    if (body instanceof Error) return Promise.reject(body);
    return Promise.resolve({
      id,
      title: `Note ${id}`,
      text: body ?? '',
      translation: '',
      l2: 1,
      owner: 1,
    } satisfies Note);
  });
}

function rowLinks(): HTMLAnchorElement[] {
  return screen
    .getAllByRole('link')
    .filter((link) => (link.getAttribute('href') ?? '').includes('noteId=')) as HTMLAnchorElement[];
}

const DATED_LIST: NoteListItem[] = [
  { id: 1, title: 'Oldest note', created_on: '2026-01-01T00:00:00Z' },
  { id: 2, title: 'Newest note', created_on: '2026-03-01T00:00:00Z' },
  { id: 3, title: 'Middle note', created_on: '2026-02-01T00:00:00Z' },
];

beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
  state.session = { status: 'authenticated', data: { user: { id: 'user-1' } } };
  state.language = {
    l1: { code: 'en', direction: 'ltr' },
    l2: { code: 'zh', direction: 'ltr' },
  };
  state.pathname = '/en/zh/dashboard';
  api.post.mockReset();
});

afterEach(() => {
  cleanup();
  clearDashboardPreviews();
  vi.restoreAllMocks();
});

describe('NotesWidget', () => {
  it('shows a skeleton, then newest notes with markdown-free excerpts and note deep links', async () => {
    const pending = deferred<NoteListItem[]>();
    mockApi({
      lists: [pending.promise],
      bodies: {
        1: '# Old heading\n\nold body',
        2: '**Newest** body\n\n- one\n- two',
        3: 'Middle *body*',
      },
    });

    render(<NotesWidget />);

    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('Newest note')).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/user-notes', expect.objectContaining({ params: { l2: 'zh' } }));

    await act(async () => {
      pending.resolve(DATED_LIST);
    });

    const newest = await screen.findByRole('link', { name: /Newest note/ });
    expect(newest.getAttribute('href')).toBe('/en/zh/reader?noteId=2');

    const rows = rowLinks();
    expect(rows.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Newest note — Newest body one two',
      'Middle note — Middle body',
    ]);
    expect(rows.map((link) => link.getAttribute('href'))).toEqual([
      '/en/zh/reader?noteId=2',
      '/en/zh/reader?noteId=3',
    ]);
    expect(screen.getByText('Newest body one two')).toBeTruthy();

    // Header title and chevron both open the Notes reader.
    expect(screen.getByRole('link', { name: 'title.notes' }).getAttribute('href')).toBe(
      '/en/zh/reader',
    );
    expect(
      screen.getByRole('link', { name: 'dashboard.open_section' }).getAttribute('href'),
    ).toBe('/en/zh/reader');

    // One 2-row page fits two notes; the third pages in through the carousel.
    fireEvent.click(screen.getByRole('button', { name: 'dashboard.carousel_next' }));
    const oldest = await screen.findByRole('link', { name: /Oldest note/ });
    expect(oldest.getAttribute('href')).toBe('/en/zh/reader?noteId=1');
    expect(oldest.getAttribute('aria-label')).toBe('Oldest note — Old heading old body');

    // Detail bodies are requested for the newest notes only (first six max).
    expect(api.get).toHaveBeenCalledWith('/user-notes/2', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(api.get).toHaveBeenCalledWith('/user-notes/3', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(api.get).toHaveBeenCalledWith('/user-notes/1', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('fetches detail bodies for only the six newest notes', async () => {
    const list: NoteListItem[] = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      title: `Note ${index + 1}`,
      created_on: `2026-01-0${index + 1}T00:00:00Z`,
    }));
    const bodies: Record<number, string> = {};
    for (const note of list) bodies[note.id] = `body ${note.id}`;
    mockApi({ lists: [list], bodies });

    render(<NotesWidget />);
    await screen.findByRole('link', { name: 'Note 8 — body 8' });

    const detailUrls = api.get.mock.calls
      .map(([url]) => url)
      .filter((url) => url !== '/user-notes');
    expect(detailUrls).toHaveLength(6);
    expect([...detailUrls].sort()).toEqual([
      '/user-notes/3',
      '/user-notes/4',
      '/user-notes/5',
      '/user-notes/6',
      '/user-notes/7',
      '/user-notes/8',
    ]);
    expect(screen.queryByText('Note 1')).toBeNull();
  });

  it('keeps a note title when its detail request fails instead of failing the widget', async () => {
    mockApi({
      lists: [
        [
          { id: 1, title: 'Broken detail', created_on: '2026-02-01T00:00:00Z' },
          { id: 2, title: 'Fine detail', created_on: '2026-01-01T00:00:00Z' },
        ],
      ],
      bodies: { 1: new Error('detail down'), 2: 'working body' },
    });

    render(<NotesWidget />);

    const broken = await screen.findByRole('link', { name: 'Broken detail' });
    const fine = await screen.findByRole('link', { name: 'Fine detail — working body' });
    expect(broken.getAttribute('href')).toBe('/en/zh/reader?noteId=1');
    expect(fine.getAttribute('href')).toBe('/en/zh/reader?noteId=2');
    expect(screen.queryByText('msg.failed_to_load_notes')).toBeNull();
    expect(screen.queryByRole('button', { name: 'action.retry' })).toBeNull();
  });

  it('shows the empty state and starts a note through the reader create flow', async () => {
    mockApi({ lists: [[]] });
    api.post.mockResolvedValue({
      id: 42,
      title: 'Untitled',
      text: '',
      translation: '',
      l2: 1,
      owner: 1,
    } satisfies Note);

    render(<NotesWidget />);

    expect(await screen.findByText('msg.no_notes_yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'title.notes' }).getAttribute('href')).toBe(
      '/en/zh/reader',
    );
    fireEvent.click(screen.getByRole('button', { name: 'action.start_note' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/user-notes', {
        title: 'msg.untitled_note',
        text: '',
        translation: '',
        l2: 'zh',
      });
    });
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/en/zh/reader?noteId=42');
    });
  });

  it('shows a retryable error when starting a note fails, then retries the create', async () => {
    mockApi({ lists: [[]] });
    api.post
      .mockRejectedValueOnce(new Error('create failed'))
      .mockResolvedValueOnce({
        id: 7,
        title: 'Untitled',
        text: '',
        translation: '',
        l2: 1,
        owner: 1,
      } satisfies Note);

    render(<NotesWidget />);
    await screen.findByText('msg.no_notes_yet');

    fireEvent.click(screen.getByRole('button', { name: 'action.start_note' }));
    expect(await screen.findByText('error.something_went_wrong')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/en/zh/reader?noteId=7');
    });
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('shows a load error with Retry instead of the empty state, then recovers', async () => {
    const first = deferred<NoteListItem[]>();
    mockApi({
      lists: [
        first.promise,
        [{ id: 9, title: 'Recovered note', created_on: '2026-01-01T00:00:00Z' }],
      ],
      bodies: { 9: 'back again' },
    });

    render(<NotesWidget />);
    await act(async () => {
      first.reject(new Error('boom'));
      await Promise.resolve();
    });

    expect(await screen.findByText('msg.failed_to_load_notes')).toBeTruthy();
    expect(screen.queryByText('msg.no_notes_yet')).toBeNull();

    const listCalls = () =>
      api.get.mock.calls.filter(([url]) => url === '/user-notes').length;
    expect(listCalls()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(
      await screen.findByRole('link', { name: 'Recovered note — back again' }),
    ).toBeTruthy();
    expect(listCalls()).toBe(2);
  });

  it('shows sign-in when signed out and never requests notes', () => {
    state.session = { status: 'unauthenticated', data: null };
    mockApi({ lists: [[]] });

    render(<NotesWidget />);

    expect(screen.getByText('dashboard.sign_in_prompt')).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'action.sign_in' }));
    expect(router.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fen%2Fzh%2Fdashboard');
  });

  it('shows the skeleton while the session status is loading', () => {
    state.session = { status: 'loading', data: null };
    mockApi({ lists: [[]] });

    render(<NotesWidget />);

    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('dashboard.sign_in_prompt')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('retains only memory previews through a dashboard remount, then updates on reconnect', async () => {
    bindDashboardPreviewOwner('user-1');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    mockApi({
      lists: [
        [{ id: 1, title: 'In-memory note', created_on: '2026-01-01T00:00:00Z' }],
        [{ id: 2, title: 'Updated note', created_on: '2026-02-01T00:00:00Z' }],
      ],
      bodies: { 1: 'private excerpt', 2: 'new excerpt' },
    });
    const dashboard = (shown: boolean, owner = 'user-1') => (
      <DashboardPreviewProvider owner={owner} l1="en" l2="zh">
        {shown && <NotesWidget />}
      </DashboardPreviewProvider>
    );
    const view = render(dashboard(true));
    await screen.findByRole('link', { name: 'In-memory note — private excerpt' });
    expect(JSON.stringify(localStorage)).not.toMatch(/In-memory note|private excerpt/);
    const called = api.get.mock.calls.length;
    view.rerender(dashboard(false));
    act(() => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    view.rerender(dashboard(true));
    const preview = await screen.findByRole('link', { name: /In-memory note.*requires_connection/ });
    expect(preview.getAttribute('aria-disabled')).toBe('true');
    expect(preview.getAttribute('href')).toBeNull();
    expect(screen.getByText('dashboard.saved_preview')).toBeTruthy();
    expect(api.get.mock.calls.length).toBe(called);
    expect(api.post).not.toHaveBeenCalled();
    act(() => {
      online.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByRole('link', { name: 'Updated note — new excerpt' })).toBeTruthy();
    expect(screen.queryByText('dashboard.saved_preview')).toBeNull();

    act(() => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      clearDashboardPreviews();
      bindDashboardPreviewOwner('user-2');
    });
    state.session = { status: 'authenticated', data: { user: { id: 'user-2' } } };
    view.rerender(dashboard(true, 'user-2'));
    expect(await screen.findByText('dashboard.offline_preview_unavailable')).toBeTruthy();
    expect(screen.queryByText('Updated note')).toBeNull();
  });

  it('keeps the current notes visible while a refresh runs, then replaces them', async () => {
    const second = deferred<NoteListItem[]>();
    mockApi({
      lists: [
        [{ id: 1, title: 'First note', created_on: '2026-01-01T00:00:00Z' }],
        second.promise,
      ],
      bodies: { 1: 'first body', 2: 'second body' },
    });

    const view = render(<NotesWidget />);
    expect(await screen.findByRole('link', { name: 'First note — first body' })).toBeTruthy();

    view.rerender(<NotesWidget refreshToken={1} />);
    await waitFor(() =>
      expect(api.get.mock.calls.filter(([url]) => url === '/user-notes').length).toBe(2),
    );
    // No skeleton or empty flash during the refresh.
    expect(screen.getByRole('link', { name: 'First note — first body' })).toBeTruthy();
    expect(screen.queryByText('msg.loading')).toBeNull();

    await act(async () => {
      second.resolve([{ id: 2, title: 'Second note', created_on: '2026-02-01T00:00:00Z' }]);
    });
    expect(await screen.findByRole('link', { name: 'Second note — second body' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /First note/ })).toBeNull();
  });

  it('shows Retry (not the empty state) when a refresh fails, then recovers on retry', async () => {
    const second = deferred<NoteListItem[]>();
    mockApi({
      lists: [
        [{ id: 1, title: 'Existing note', created_on: '2026-01-01T00:00:00Z' }],
        second.promise,
        [{ id: 2, title: 'Recovered note', created_on: '2026-02-01T00:00:00Z' }],
      ],
      bodies: { 1: 'existing body', 2: 'recovered body' },
    });

    const view = render(<NotesWidget />);
    await screen.findByRole('link', { name: 'Existing note — existing body' });

    view.rerender(<NotesWidget refreshToken={1} />);
    await waitFor(() =>
      expect(api.get.mock.calls.filter(([url]) => url === '/user-notes').length).toBe(2),
    );

    await act(async () => {
      second.reject(new Error('refresh failed'));
      await Promise.resolve();
    });

    expect(await screen.findByText('msg.failed_to_load_notes')).toBeTruthy();
    expect(screen.queryByText('msg.no_notes_yet')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(
      await screen.findByRole('link', { name: 'Recovered note — recovered body' }),
    ).toBeTruthy();
  });

  it('ignores a stale refresh response once a newer refresh has settled', async () => {
    const stale = deferred<NoteListItem[]>();
    mockApi({
      lists: [
        [{ id: 1, title: 'Initial note', created_on: '2026-01-01T00:00:00Z' }],
        stale.promise,
        [{ id: 2, title: 'Fresh note', created_on: '2026-02-01T00:00:00Z' }],
      ],
      bodies: { 1: 'initial body', 2: 'fresh body', 3: 'stale body' },
    });

    const view = render(<NotesWidget />);
    await screen.findByRole('link', { name: 'Initial note — initial body' });

    view.rerender(<NotesWidget refreshToken={1} />);
    await waitFor(() =>
      expect(api.get.mock.calls.filter(([url]) => url === '/user-notes').length).toBe(2),
    );
    view.rerender(<NotesWidget refreshToken={2} />);
    expect(await screen.findByRole('link', { name: 'Fresh note — fresh body' })).toBeTruthy();

    await act(async () => {
      stale.resolve([{ id: 3, title: 'Stale note', created_on: '2026-03-01T00:00:00Z' }]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Stale note')).toBeNull();
    expect(screen.getByRole('link', { name: 'Fresh note — fresh body' })).toBeTruthy();
  });

  it('drops the previous pair immediately and ignores a late response from it', async () => {
    const zh = deferred<NoteListItem[]>();
    const fr = deferred<NoteListItem[]>();
    mockApi({
      lists: [zh.promise, fr.promise],
      bodies: { 1: '中文内容', 2: 'contenu français' },
    });

    const view = render(<NotesWidget />);
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/user-notes', expect.objectContaining({ params: { l2: 'zh' } })),
    );

    state.language.l2 = { code: 'fr', direction: 'ltr' };
    view.rerender(<NotesWidget />);

    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/user-notes', expect.objectContaining({ params: { l2: 'fr' } })),
    );
    // The new pair starts from its skeleton, never from the old pair's rows.
    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('Chinese note')).toBeNull();

    await act(async () => {
      fr.resolve([{ id: 2, title: 'French note', created_on: '2026-01-01T00:00:00Z' }]);
    });
    expect(await screen.findByRole('link', { name: 'French note — contenu français' })).toBeTruthy();

    // The Chinese list arrives late; it must neither render nor fetch details.
    await act(async () => {
      zh.resolve([{ id: 1, title: 'Chinese note', created_on: '2026-02-01T00:00:00Z' }]);
      await zh.promise;
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Chinese note')).toBeNull();
    expect(screen.getByRole('link', { name: 'French note — contenu français' })).toBeTruthy();
    expect(api.get.mock.calls.some(([url]) => url === '/user-notes/1')).toBe(false);
  });
});
