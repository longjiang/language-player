import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PageContainer } from '@/components/layout/PageContainer';
import { ChatConversationView } from '@/components/ai-chat/ChatConversationView';

/**
 * One AI Chat conversation, at `/(tabs)/(vocab)/ai-chat/<id>`.
 *
 * The view itself lives in `components/ai-chat/ChatConversationView` because the textbook's
 * role-play task (C ➐) mounts the same conversation in a full-screen panel over a task rather
 * than at this route (SPEC-095, ADR-0056). Keeping the screen here and the view there means a
 * change to the chat lands in both places by construction, which is the whole point of the
 * extraction.
 */
export default function AiChatConversationScreen() {
  const { conversationId } = useLocalSearchParams<{ conversationId: string }>();

  return (
    <PageContainer fullWidth>
      <ChatConversationView conversationId={conversationId} />
    </PageContainer>
  );
}
