// @vitest-environment jsdom
/**
 * SPEC-115 — the history row menu can start a new conversation from the same
 * scene. This pins the menu item, the session draft and the navigation target.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AiChatMirrorConversation } from '@langplayer/shared';
import { readAiChatDraft } from '@/lib/ai-chat-storage';

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
const ctx = vi.hoisted(() => ({
  remove: vi.fn(),
  refresh: vi.fn(),
  conversations: [] as AiChatMirrorConversation[],
}));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/en/zh/ai-chat',
}));
vi.mock('next/link', () => ({
  default: (props: { children?: React.ReactNode }) => <>{props.children}</>,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/logger', () => ({ log: () => {} }));
vi.mock('@/components/ai-chat/ai-chat-provider', () => ({
  useAiChatContext: () => ({
    conversations: ctx.conversations,
    loading: false,
    error: false,
    refresh: ctx.refresh,
    remove: ctx.remove,
    cacheConversation: vi.fn(),
    patchConversation: vi.fn(),
  }),
}));

import { ChatHistoryPane } from './chat-history-pane';

const CONVERSATION: AiChatMirrorConversation = {
  id: 'conv-1',
  l1Code: 'fr',
  l2Code: 'zh',
  situation: 'A ticket hall near Shanghai Hongqiao.',
  studentRole: 'a traveller',
  aiRole: 'a ticket clerk',
  title: 'Hongqiao Ticket Clerk',
  avatar: null,
  createdAt: 1,
  updatedAt: 2,
  messageCount: 1,
  messages: [
    {
      id: 'm1',
      role: 'assistant',
      segments: [{ type: 'dialogue', text: '你好' }],
      createdAt: 1,
    },
  ],
};

beforeEach(() => {
  window.sessionStorage.clear();
  vi.clearAllMocks();
  ctx.conversations = [CONVERSATION];
});

describe('ChatHistoryPane row menu', () => {
  it('starts a new chat with the conversation details prefilled', async () => {
    render(<ChatHistoryPane />);

    fireEvent.click(screen.getByRole('button', { name: 'action.more' }));
    fireEvent.click(await screen.findByText('action.new_chat_same_details'));

    expect(router.push).toHaveBeenCalledWith('/en/zh/ai-chat/new');
    // The row may come from another UI language; the draft uses the current pair.
    expect(readAiChatDraft('en', 'zh')).toMatchObject({
      situation: CONVERSATION.situation,
      studentRole: CONVERSATION.studentRole,
      aiRole: CONVERSATION.aiRole,
    });
  });

  it('still deletes from the same menu', async () => {
    render(<ChatHistoryPane />);

    fireEvent.click(screen.getByRole('button', { name: 'action.more' }));
    fireEvent.click(await screen.findByText('action.delete_conversation'));

    expect(ctx.remove).not.toHaveBeenCalled(); // confirmation dialog first
    expect(await screen.findByText('msg.delete_conversation_confirm')).toBeTruthy();
  });
});
