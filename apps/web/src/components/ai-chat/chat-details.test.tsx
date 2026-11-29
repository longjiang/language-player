// @vitest-environment jsdom
/**
 * SPEC-115 — the conversation header keeps the full scene reachable.
 * The header truncates both lines; this dialog is the "more details" surface.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AiChatConversation } from '@langplayer/shared';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' } }),
}));
vi.mock('@/lib/logger', () => ({ log: () => {} }));

import { ChatDetailsDialog } from './chat-details';

const CONVERSATION: AiChatConversation = {
  id: 'conv-1',
  l1Code: 'en',
  l2Code: 'zh',
  situation:
    'Late afternoon in a cramped, fluorescent-lit ticket hall near Shanghai Hongqiao. Only one window is open.',
  studentRole: 'a traveller going to Wuhu',
  aiRole: 'a ticket clerk',
  title: 'Hongqiao Ticket Clerk',
  avatar: { row: 2, col: 16 },
  createdAt: 1_795_968_017_190,
  updatedAt: 1_795_968_100_000,
  messageCount: 8,
};

describe('ChatDetailsDialog', () => {
  it('shows the full situation, both roles, language pair and creation date', () => {
    render(
      <ChatDetailsDialog conversation={CONVERSATION} open onOpenChange={() => {}} />,
    );

    expect(screen.getByText('Hongqiao Ticket Clerk')).toBeTruthy();
    expect(screen.getByText(CONVERSATION.situation)).toBeTruthy();
    expect(screen.getByText(CONVERSATION.studentRole)).toBeTruthy();
    expect(screen.getByText(CONVERSATION.aiRole)).toBeTruthy();
    expect(screen.getAllByText('English → Chinese').length).toBeGreaterThan(0);
    expect(screen.getByText('label.created')).toBeTruthy();
  });

  it('renders nothing while closed', () => {
    render(
      <ChatDetailsDialog
        conversation={CONVERSATION}
        open={false}
        onOpenChange={() => {}}
      />,
    );
    expect(screen.queryByText(CONVERSATION.situation)).toBeNull();
  });
});
