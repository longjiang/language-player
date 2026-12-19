// @vitest-environment jsdom
/**
 * SPEC-146 — AI Chat dashboard widget.
 *
 * Covers: session loading → skeleton, signed-out (no fetch, sign-in callback),
 * subscription loading → skeleton, signed-in non-Pro → upgrade gate with no
 * fetch, Pro loading → sorted conversations with title/subtitle and links,
 * empty → Start a chat, error → retry, refresh keeping content + stale refresh
 * isolation, L2 switch isolation and sign-out/user-switch privacy.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiChatConversation } from '@langplayer/shared';

type Direction = 'ltr' | 'rtl';

const state = vi.hoisted(() => ({
  session: {
    status: 'authenticated',
    data: { user: { id: 'user-1' } },
  } as {
    status?: string;
    data?: { user?: { id?: string } } | null;
  },
  subscription: { loaded: true, isPro: true } as { loaded: boolean; isPro: boolean },
  language: {
    l1: { code: 'en', direction: 'ltr' as const },
    l2: { code: 'zh', direction: 'ltr' as const },
  } as {
    l1: { code: string; direction: Direction };
    l2: { code: string; direction: Direction };
  },
  pathname: '/en/zh/dashboard',
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
const api = vi.hoisted(() => ({ list: vi.fn() }));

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
vi.mock('@/providers/subscription-provider', () => ({
  useSubscriptionContext: () => state.subscription,
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/logger', () => ({
  log: () => {},
  logwarn: () => {},
  logerr: () => {},
}));
vi.mock('@langplayer/api-client', () => ({
  listAiChatConversations: (...args: unknown[]) => api.list(...args),
}));

import { AiChatWidget } from '@/components/dashboard/ai-chat-widget';
import { readAiChatMirror, writeAiChatMirror } from '@/lib/ai-chat-storage';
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

type ListResponse = { conversations: AiChatConversation[] };
type ListResult = ListResponse | Promise<ListResponse>;

/** `results` is consumed in call order; the last entry repeats. */
function mockList(results: ListResult[]) {
  let call = 0;
  api.list.mockImplementation(() => {
    const entry = results[Math.min(call, results.length - 1)]!;
    call += 1;
    return Promise.resolve(entry);
  });
}

function conversation(
  overrides: Partial<AiChatConversation> & { id: string },
): AiChatConversation {
  return {
    l1Code: 'en',
    l2Code: 'zh',
    situation: 'At a tea shop',
    studentRole: 'a customer',
    aiRole: 'a tea seller',
    title: 'Tea Shop',
    avatar: null,
    createdAt: 100,
    updatedAt: 100,
    messageCount: 2,
    ...overrides,
  };
}

function rowLinks(): HTMLAnchorElement[] {
  return screen
    .getAllByRole('link')
    .filter((link) => (link.getAttribute('href') ?? '').includes('/ai-chat/')) as HTMLAnchorElement[];
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  resetDashboardCarouselMemory();
  state.session = { status: 'authenticated', data: { user: { id: 'user-1' } } };
  state.subscription = { loaded: true, isPro: true };
  state.language = {
    l1: { code: 'en', direction: 'ltr' },
    l2: { code: 'zh', direction: 'ltr' },
  };
  state.pathname = '/en/zh/dashboard';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AiChatWidget', () => {
  it('renders a saved list without a request, blocks offline navigation, and refreshes on reconnect', async () => {
    const online = vi.mocked(Object.getOwnPropertyDescriptor(window.navigator, 'onLine')!.get!);
    online.mockReturnValue(false);
    writeAiChatMirror('zh', 'user-1', [{ ...conversation({ id: 'cached' }), messages: [] }]);
    const view = render(<AiChatWidget />);
    expect(await screen.findByText('Tea Shop')).toBeTruthy();
    expect(screen.getByText('dashboard.saved_preview')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Tea Shop.*dashboard.online_preview_requires_connection/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByText('action.start_chat')).toBeNull();
    expect(api.list).not.toHaveBeenCalled();

    mockList([{ conversations: [] }]);
    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event('online')));
    expect(await screen.findByText('msg.ai_chat_empty_hint')).toBeTruthy();
    expect(screen.queryByText('Tea Shop')).toBeNull();
    expect(readAiChatMirror('zh', 'user-1')).toEqual([]);
    view.unmount();
  });

  it('does not confuse another owner or uncached language with a known empty list', async () => {
    vi.mocked(Object.getOwnPropertyDescriptor(window.navigator, 'onLine')!.get!).mockReturnValue(false);
    writeAiChatMirror('zh', 'different-user', [{ ...conversation({ id: 'private' }), messages: [] }]);
    render(<AiChatWidget />);
    expect(await screen.findByText('dashboard.offline_preview_unavailable')).toBeTruthy();
    expect(screen.queryByText('Tea Shop')).toBeNull();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();
    expect(api.list).not.toHaveBeenCalled();
  });

  it('shows the skeleton while the session is loading and does not fetch conversations', () => {
    state.session = { status: 'loading', data: null };
    mockList([{ conversations: [] }]);

    render(<AiChatWidget />);

    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('msg.sign_in_to_ai_chat')).toBeNull();
    expect(api.list).not.toHaveBeenCalled();
  });

  it('shows sign-in when signed out, never fetches, and ignores refreshToken', () => {
    state.session = { status: 'unauthenticated', data: null };
    mockList([{ conversations: [conversation({ id: 'c1' })] }]);

    const view = render(<AiChatWidget />);

    expect(screen.getByText('msg.sign_in_to_ai_chat')).toBeTruthy();
    expect(screen.queryByText('msg.ai_chat_pro_banner')).toBeNull();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();
    expect(api.list).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'action.sign_in' }));
    expect(router.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fen%2Fzh%2Fdashboard');

    view.rerender(<AiChatWidget refreshToken={1} />);
    expect(api.list).not.toHaveBeenCalled();
    expect(screen.getByText('msg.sign_in_to_ai_chat')).toBeTruthy();
  });

  it('shows the upgrade path for a signed-in non-Pro learner and never fetches', () => {
    state.subscription = { loaded: true, isPro: false };
    mockList([{ conversations: [conversation({ id: 'c1' })] }]);

    const view = render(<AiChatWidget />);

    expect(screen.getByText('msg.ai_chat_pro_banner')).toBeTruthy();
    const upgrade = screen.getByRole('link', { name: 'action.upgrade_to_pro' });
    expect(upgrade.getAttribute('href')).toBe('/en/zh/go-pro');
    expect(api.list).not.toHaveBeenCalled();
    // No false new-chat promise for a non-Pro learner.
    expect(screen.queryByText('action.start_chat')).toBeNull();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();

    view.rerender(<AiChatWidget refreshToken={1} />);
    expect(api.list).not.toHaveBeenCalled();
  });

  it('shows a skeleton (not the gate or an empty state) while the subscription check is loading', () => {
    state.subscription = { loaded: false, isPro: false };
    mockList([{ conversations: [] }]);

    render(<AiChatWidget />);

    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('msg.ai_chat_pro_banner')).toBeNull();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();
    expect(api.list).not.toHaveBeenCalled();
  });

  it('loads once the plan check settles on Pro and does not fetch before that', async () => {
    state.subscription = { loaded: false, isPro: false };
    mockList([
      { conversations: [conversation({ id: 'c1', title: 'Tea Shop', updatedAt: 10 })] },
    ]);

    const view = render(<AiChatWidget />);
    expect(api.list).not.toHaveBeenCalled();

    state.subscription = { loaded: true, isPro: true };
    view.rerender(<AiChatWidget />);

    expect(await screen.findByRole('link', { name: 'Tea Shop — a tea seller · At a tea shop' })).toBeTruthy();
    expect(api.list).toHaveBeenCalledWith('zh');
  });

  it('shows a skeleton, then conversations sorted by updatedAt with title/subtitle and links', async () => {
    const pending = deferred<ListResponse>();
    mockList([pending.promise]);

    render(<AiChatWidget />);

    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('Tea Shop')).toBeNull();
    expect(api.list).toHaveBeenCalledWith('zh');

    await act(async () => {
      pending.resolve({
        conversations: [
          conversation({
            id: 'c1',
            title: 'Tea Shop',
            aiRole: 'a tea seller',
            situation: 'At a tea shop',
            updatedAt: 100,
          }),
          conversation({
            id: 'c2',
            title: null,
            aiRole: 'a ticket clerk',
            situation: 'Buying a ticket at Hongqiao station',
            updatedAt: 300,
          }),
          conversation({
            id: 'c3',
            title: 'Old Chat',
            aiRole: 'a tour guide',
            situation: 'A walk through the old town',
            updatedAt: 200,
          }),
        ],
      });
    });

    const rows = rowLinks();
    expect(rows.map((link) => link.getAttribute('href'))).toEqual([
      '/en/zh/ai-chat/c2',
      '/en/zh/ai-chat/c3',
    ]);
    // The missing title falls back to the shared role/situation label, and the
    // subtitle comes from the shared helper. The accessible name reads the
    // fallback subtitle once instead of repeating it as title + subtitle.
    expect(
      screen.getAllByText('a ticket clerk · Buying a ticket at Hongqiao station').length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole('link', { name: 'a ticket clerk · Buying a ticket at Hongqiao station' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', {
        name: 'Old Chat — a tour guide · A walk through the old town',
      }),
    ).toBeTruthy();

    // Header title and chevron both open AI Chat.
    expect(screen.getByRole('link', { name: 'title.ai_chat' }).getAttribute('href')).toBe(
      '/en/zh/ai-chat',
    );
    expect(
      screen.getByRole('link', { name: 'dashboard.open_section' }).getAttribute('href'),
    ).toBe('/en/zh/ai-chat');

    // Two rows per page; the third (oldest) conversation is on page two.
    fireEvent.click(screen.getByRole('button', { name: 'dashboard.carousel_next' }));
    const tea = await screen.findByRole('link', {
      name: 'Tea Shop — a tea seller · At a tea shop',
    });
    expect(tea.getAttribute('href')).toBe('/en/zh/ai-chat/c1');
    expect(screen.queryByRole('link', { name: /Old Chat/ })).toBeNull();
  });

  it('shows the Pro empty state with Start a chat → the new-chat flow', async () => {
    mockList([{ conversations: [] }]);

    render(<AiChatWidget />);

    expect(await screen.findByText('msg.ai_chat_empty_hint')).toBeTruthy();
    const start = screen.getByRole('link', { name: 'action.start_chat' });
    expect(start.getAttribute('href')).toBe('/en/zh/ai-chat/new');
    expect(screen.queryByText('msg.ai_chat_pro_banner')).toBeNull();
    expect(screen.queryByText('msg.ai_chat_load_failed')).toBeNull();
  });

  it('shows a load error with Retry instead of the empty state, then recovers', async () => {
    api.list
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({
        conversations: [conversation({ id: 'c1', title: 'Recovered chat', updatedAt: 10 })],
      });

    render(<AiChatWidget />);

    expect(await screen.findByText('msg.ai_chat_load_failed')).toBeTruthy();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(
      await screen.findByRole('link', { name: 'Recovered chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('keeps the saved list and shows Retry when a refresh fails, then recovers on retry', async () => {
    const second = deferred<ListResponse>();
    mockList([
      { conversations: [conversation({ id: 'c1', title: 'Existing chat', updatedAt: 10 })] },
      second.promise,
      { conversations: [conversation({ id: 'c2', title: 'Recovered chat', updatedAt: 20 })] },
    ]);

    const view = render(<AiChatWidget />);
    await screen.findByRole('link', { name: 'Existing chat — a tea seller · At a tea shop' });

    view.rerender(<AiChatWidget refreshToken={1} />);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));

    await act(async () => {
      second.reject(new Error('refresh failed'));
      await Promise.resolve();
    });

    expect(await screen.findByText('dashboard.saved_preview')).toBeTruthy();
    expect(screen.getByText('Existing chat')).toBeTruthy();
    expect(screen.queryByText('msg.ai_chat_empty_hint')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(
      await screen.findByRole('link', { name: 'Recovered chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();
  });

  it('keeps the current conversations while a refresh runs and ignores a stale refresh', async () => {
    const stale = deferred<ListResponse>();
    mockList([
      { conversations: [conversation({ id: 'c1', title: 'Initial chat', updatedAt: 10 })] },
      stale.promise,
      { conversations: [conversation({ id: 'c2', title: 'Fresh chat', updatedAt: 20 })] },
    ]);

    const view = render(<AiChatWidget />);
    await screen.findByRole('link', { name: 'Initial chat — a tea seller · At a tea shop' });

    view.rerender(<AiChatWidget refreshToken={1} />);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    // The refresh keeps the previous content and shows no skeleton.
    expect(
      screen.getByRole('link', { name: 'Initial chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();
    expect(screen.queryByText('msg.loading')).toBeNull();

    view.rerender(<AiChatWidget refreshToken={2} />);
    expect(
      await screen.findByRole('link', { name: 'Fresh chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();

    await act(async () => {
      stale.resolve({
        conversations: [conversation({ id: 'c3', title: 'Stale chat', updatedAt: 30 })],
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Stale chat')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Fresh chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();
  });

  it('drops the previous pair immediately and ignores a late response from it', async () => {
    const zh = deferred<ListResponse>();
    const fr = deferred<ListResponse>();
    mockList([zh.promise, fr.promise]);

    const view = render(<AiChatWidget />);
    await waitFor(() => expect(api.list).toHaveBeenCalledWith('zh'));

    state.language.l2 = { code: 'fr', direction: 'ltr' };
    view.rerender(<AiChatWidget />);
    await waitFor(() => expect(api.list).toHaveBeenCalledWith('fr'));

    // New pair starts from its skeleton — never from the old pair's rows.
    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('Chinese chat')).toBeNull();

    await act(async () => {
      fr.resolve({
        conversations: [conversation({ id: 'c2', title: 'French chat', updatedAt: 20 })],
      });
    });
    expect(
      await screen.findByRole('link', { name: 'French chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();

    // The Chinese list arrives late and must be ignored.
    await act(async () => {
      zh.resolve({
        conversations: [conversation({ id: 'c1', title: 'Chinese chat', updatedAt: 30 })],
      });
      await zh.promise;
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Chinese chat')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'French chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();

    // A further switch clears the French rows during its first load.
    const de = deferred<ListResponse>();
    api.list.mockReturnValueOnce(de.promise);
    state.language.l2 = { code: 'de', direction: 'ltr' };
    view.rerender(<AiChatWidget />);
    expect(screen.queryByText('French chat')).toBeNull();
    expect(screen.getByText('msg.loading')).toBeTruthy();

    await act(async () => {
      de.resolve({
        conversations: [conversation({ id: 'c3', title: 'German chat', updatedAt: 40 })],
      });
    });
    expect(
      await screen.findByRole('link', { name: 'German chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();
  });

  it('clears conversations when signed out and never reuses another account cache', async () => {
    const second = deferred<ListResponse>();
    mockList([
      { conversations: [conversation({ id: 'c1', title: 'Private chat', updatedAt: 10 })] },
      second.promise,
    ]);

    const view = render(<AiChatWidget />);
    expect(
      await screen.findByRole('link', { name: 'Private chat — a tea seller · At a tea shop' }),
    ).toBeTruthy();

    state.session = { status: 'unauthenticated', data: null };
    view.rerender(<AiChatWidget />);
    expect(screen.getByText('msg.sign_in_to_ai_chat')).toBeTruthy();
    expect(screen.queryByText('Private chat')).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(1);

    // A different account gets its own scope: a fresh skeleton, no old rows.
    state.session = { status: 'authenticated', data: { user: { id: 'user-2' } } };
    view.rerender(<AiChatWidget />);
    expect(screen.getByText('msg.loading')).toBeTruthy();
    expect(screen.queryByText('Private chat')).toBeNull();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));

    await act(async () => {
      second.resolve({
        conversations: [conversation({ id: 'c2', title: 'Second account chat', updatedAt: 20 })],
      });
    });
    expect(
      await screen.findByRole('link', {
        name: 'Second account chat — a tea seller · At a tea shop',
      }),
    ).toBeTruthy();
  });
});
