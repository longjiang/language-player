'use client';

import { useParams } from 'next/navigation';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { ChatConversation } from '@/components/ai-chat/chat-conversation';
import { ChatProGate } from '@/components/ai-chat/chat-pro-gate';

export default function AiChatConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const { isPro, loaded } = useSubscriptionContext();

  if (!loaded) {
    return <div className="flex flex-1 items-center justify-center p-8" />;
  }
  if (!isPro) return <ChatProGate />;

  return <ChatConversation conversationId={params.conversationId} />;
}
