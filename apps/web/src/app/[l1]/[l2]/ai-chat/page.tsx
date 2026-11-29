'use client';

import { Loader2 } from 'lucide-react';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { ChatHistoryPane } from '@/components/ai-chat/chat-history-pane';
import { ChatEmptyState } from '@/components/ai-chat/chat-empty-state';
import { ChatProGate } from '@/components/ai-chat/chat-pro-gate';

/** AI Chat: the mobile list, or the desktop empty right pane. */
export default function AiChatPage() {
  const { isPro, loaded } = useSubscriptionContext();

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!isPro) return <ChatProGate />;

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:hidden">
        <ChatHistoryPane />
      </div>
      <ChatEmptyState />
    </>
  );
}
