'use client';

import { AiChatProvider } from '@/components/ai-chat/ai-chat-provider';
import { ChatHistoryPane } from '@/components/ai-chat/chat-history-pane';
import { usePreloadAvatarSheet } from '@/components/ai-chat/chat-avatar';

/**
 * AI Chat shell (SPEC-115). The history pane is fixed on desktop; below `lg`
 * the list page renders the same pane full width, and the conversation/new
 * pages take the whole area.
 */
export default function AiChatLayout({ children }: { children: React.ReactNode }) {
  usePreloadAvatarSheet();

  return (
    <AiChatProvider>
      <div className="mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-6xl gap-3 px-2 py-2 lg:gap-4 lg:px-4 lg:py-4">
        <aside className="hidden w-80 shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card lg:flex">
          <ChatHistoryPane />
        </aside>
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
          {children}
        </section>
      </div>
    </AiChatProvider>
  );
}
