'use client';

import { useSubscriptionContext } from '@/providers/subscription-provider';
import { NewChatForm } from '@/components/ai-chat/new-chat-form';
import { ChatProGate } from '@/components/ai-chat/chat-pro-gate';

export default function NewAiChatPage() {
  const { isPro, loaded } = useSubscriptionContext();
  if (!loaded) {
    return <div className="flex flex-1 items-center justify-center p-8" />;
  }
  if (!isPro) return <ChatProGate />;
  return <NewChatForm />;
}
