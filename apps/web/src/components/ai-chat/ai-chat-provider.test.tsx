// @vitest-environment jsdom
/**
 * SPEC-115 — the AI Chat list provider's session gate.
 *
 * The reported 401 happened because the provider fetched the list as soon as the
 * route mounted, while NextAuth had no session. These tests pin the three states
 * (loading, signed out, signed in) and that the server list, not a previous
 * account's mirror, is what renders.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AiChatConversation, AiChatMirrorConversation } from '@langplayer/shared';
import { readAiChatMirror, writeAiChatMirror } from '@/lib/ai-chat-storage';

const sessionState = vi.hoisted(() => ({
  value: { data: null as { user: { id: string } } | null, status: 'unauthenticated' as string },
}));

const api = vi.hoisted(() => ({
  list: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => sessionState.value,
}));

vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }),
}));

vi.mock('@/lib/logger', () => ({ log: () => {} }));

vi.mock('@langplayer/api-client', () => ({
  listAiChatConversations: (...args: unknown[]) => api.list(...args),
  deleteAiChatConversation: (...args: unknown[]) => api.remove(...args),
}));

import { AiChatProvider, useAiChatContext } from './ai-chat-provider';

function serverConversation(
  id: string,
  overrides: Partial<AiChatConversation> = {},
): AiChatConversation {
  return {
    id,
    l1Code: 'en',
    l2Code: 'zh',
    situation: 'A shop',
    studentRole: 'a shopper',
    aiRole: 'a clerk',
    title: `Server ${id}`,
    avatar: null,
    createdAt: 1,
    updatedAt: 2,
    messageCount: 1,
    ...overrides,
  };
}

function mirrorConversation(
  id: string,
  overrides: Partial<AiChatMirrorConversation> = {},
): AiChatMirrorConversation {
  return {
    ...serverConversation(id),
    title: `Local ${id}`,
    messages: [
      {
        id: `m-${id}`,
        role: 'assistant',
        segments: [{ type: 'dialogue', text: 'cached' }],
        createdAt: 1,
      },
    ],
    ...overrides,
  };
}

function Probe() {
  const ctx = useAiChatContext();
  return (
    <div>
      <span data-testid="loading">{String(ctx.loading)}</span>
      <span data-testid="error">{String(ctx.error)}</span>
      <span data-testid="ids">{ctx.conversations.map((conversation) => conversation.id).join(',')}</span>
      <span data-testid="titles">
        {ctx.conversations.map((conversation) => conversation.title ?? '').join(',')}
      </span>
      <span data-testid="messages">
        {ctx.conversations.map((conversation) => conversation.messages.length).join(',')}
      </span>
      <button type="button" onClick={() => void ctx.remove('server-1').catch(() => {})}>
        delete
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <AiChatProvider>
      <Probe />
    </AiChatProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  sessionState.value = { data: null, status: 'unauthenticated' };
});

describe('AiChatProvider session gate', () => {
  it('does not request the list while the session is still loading', () => {
    sessionState.value = { data: null, status: 'loading' };
    renderProvider();

    expect(screen.getByTestId('loading').textContent).toBe('true');
    expect(api.list).not.toHaveBeenCalled();
  });

  it('does not request the list when signed out and drops another account mirror', async () => {
    writeAiChatMirror('zh', 'u1', [mirrorConversation('stale')]);
    renderProvider();

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(api.list).not.toHaveBeenCalled();
    expect(screen.getByTestId('ids').textContent).toBe('');
    expect(screen.getByTestId('error').textContent).toBe('false');
  });

  it('loads the server list once signed in and keeps cached messages', async () => {
    sessionState.value = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    writeAiChatMirror('zh', 'u1', [
      mirrorConversation('server-1', { messages: mirrorConversation('server-1').messages }),
      mirrorConversation('local-only'),
    ]);
    api.list.mockResolvedValue({
      conversations: [serverConversation('server-1', { title: 'From server' })],
    });

    renderProvider();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
    expect(api.list).toHaveBeenCalledWith('zh');
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe('server-1'));
    expect(screen.getByTestId('titles').textContent).toBe('From server');
    expect(screen.getByTestId('messages').textContent).toBe('1');
    expect(screen.getByTestId('error').textContent).toBe('false');
  });

  it('keeps the mirror visible and reports an error when the list request fails', async () => {
    sessionState.value = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    writeAiChatMirror('zh', 'u1', [mirrorConversation('cached')]);
    api.list.mockRejectedValue({ message: 'Network Error' });

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('true'));
    expect(screen.getByTestId('ids').textContent).toBe('cached');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('does not display old owner or legacy data before the server confirms matching IDs', async () => {
    sessionState.value = { data: { user: { id: 'u2' } }, status: 'authenticated' };
    const legacy = [mirrorConversation('match'), mirrorConversation('private')];
    window.localStorage.setItem('lp:ai-chat:v1:zh', JSON.stringify({ version: 1, conversations: legacy }));
    let finish!: (data: { conversations: AiChatConversation[] }) => void;
    api.list.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    renderProvider();
    expect(screen.getByTestId('ids').textContent).toBe('');
    expect(readAiChatMirror('zh', 'u2')).toBeNull();
    finish({ conversations: [serverConversation('match')] });
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe('match'));
    expect(screen.getByTestId('titles').textContent).toBe('Server match');
    expect(screen.getByTestId('messages').textContent).toBe('1');
    expect(readAiChatMirror('zh', 'u1')).toBeNull();
    expect(readAiChatMirror('zh', 'u2')?.map(row => row.id)).toEqual(['match']);
  });

  it('preserves a newer message that another reader saved during a dashboard refresh', async () => {
    sessionState.value = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    writeAiChatMirror('zh', 'u1', [mirrorConversation('match', { messages: [] })]);
    let finish!: (data: { conversations: AiChatConversation[] }) => void;
    api.list.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe('match'));
    writeAiChatMirror('zh', 'u1', [mirrorConversation('match')]);
    finish({ conversations: [serverConversation('match')] });
    await waitFor(() => expect(screen.getByTestId('titles').textContent).toBe('Server match'));
    expect(screen.getByTestId('messages').textContent).toBe('1');
    expect(readAiChatMirror('zh', 'u1')?.[0]?.messages[0]?.id).toBe('m-match');
  });

  it('removes a conversation only after the server confirms the delete', async () => {
    sessionState.value = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    api.list.mockResolvedValue({ conversations: [serverConversation('server-1')] });
    api.remove.mockResolvedValue({ deleted: true });

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe('server-1'));

    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe(''));
    expect(api.remove).toHaveBeenCalledWith('server-1');
  });

  it('keeps the row when the delete request fails', async () => {
    sessionState.value = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    api.list.mockResolvedValue({ conversations: [serverConversation('server-1')] });
    api.remove.mockRejectedValue({ message: 'not_found' });

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('ids').textContent).toBe('server-1'));

    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalled());
    expect(screen.getByTestId('ids').textContent).toBe('server-1');
  });
});
