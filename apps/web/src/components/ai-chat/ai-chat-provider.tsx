'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  AiChatConversation,
  AiChatConversationDetail,
  AiChatMirrorConversation,
} from '@langplayer/shared';
import {
  deleteAiChatConversation,
  listAiChatConversations,
} from '@langplayer/api-client';
import { mergeConversationLists, sortConversations } from '@langplayer/utils';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/providers/language-provider';
import { log } from '@/lib/logger';
import { readAiChatMirror, writeAiChatMirror } from '@/lib/ai-chat-storage';

interface AiChatContextValue {
  conversations: AiChatMirrorConversation[];
  loading: boolean;
  error: boolean;
  refresh: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  cacheConversation: (detail: AiChatConversationDetail) => void;
  patchConversation: (id: string, patch: Partial<AiChatConversation>) => void;
}

const AiChatContext = createContext<AiChatContextValue | null>(null);

/**
 * AI Chat list state (SPEC-115).
 *
 * The mirror renders immediately; the server list replaces it on every load
 * (server is authoritative, so a delete on another device propagates). Cached
 * messages are kept only for conversations the server still lists.
 */
export function AiChatProvider({ children }: { children: ReactNode }) {
  const { l2 } = useLanguage();
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const [conversations, setConversations] = useState<AiChatMirrorConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    try {
      const response = await listAiChatConversations(l2.code);
      setConversations((prev) => {
        const merged = mergeConversationLists(prev, response.conversations);
        writeAiChatMirror(l2.code, merged);
        return merged;
      });
      log('[LP Web] ai chat list loaded', {
        l2: l2.code,
        count: response.conversations.length,
      });
    } catch (err) {
      log('[LP Web] ai chat list failed', {
        l2: l2.code,
        error: (err as Error)?.message ?? String(err),
      });
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [l2.code, userId]);

  useEffect(() => {
    if (status === 'loading') {
      setLoading(true);
      return;
    }
    if (!userId) {
      // Signed out: no request (the endpoint is authenticated) and no mirror
      // from a previous account on this device.
      setConversations([]);
      setError(false);
      setLoading(false);
      return;
    }
    const cached = readAiChatMirror(l2.code);
    setConversations(cached);
    setLoading(true);
    void refresh();
  }, [l2.code, status, userId, refresh]);

  const remove = useCallback(
    async (id: string) => {
      await deleteAiChatConversation(id);
      setConversations((prev) => {
        const next = prev.filter((conversation) => conversation.id !== id);
        writeAiChatMirror(l2.code, next);
        return next;
      });
    },
    [l2.code],
  );

  const cacheConversation = useCallback(
    (detail: AiChatConversationDetail) => {
      setConversations((prev) => {
        const { messages, ...conversation } = detail;
        const cached: AiChatMirrorConversation = {
          ...conversation,
          messageCount: messages.length,
          messages,
        };
        const next = sortConversations([
          cached,
          ...prev.filter((item) => item.id !== detail.id),
        ]);
        writeAiChatMirror(l2.code, next);
        return next;
      });
    },
    [l2.code],
  );

  const patchConversation = useCallback(
    (id: string, patch: Partial<AiChatConversation>) => {
      setConversations((prev) => {
        const next = sortConversations(
          prev.map((conversation) =>
            conversation.id === id ? { ...conversation, ...patch } : conversation,
          ),
        );
        writeAiChatMirror(l2.code, next);
        return next;
      });
    },
    [l2.code],
  );

  const value = useMemo(
    () => ({
      conversations,
      loading,
      error,
      refresh,
      remove,
      cacheConversation,
      patchConversation,
    }),
    [conversations, loading, error, refresh, remove, cacheConversation, patchConversation],
  );

  return <AiChatContext.Provider value={value}>{children}</AiChatContext.Provider>;
}

export function useAiChatContext(): AiChatContextValue {
  const ctx = useContext(AiChatContext);
  if (!ctx) throw new Error('useAiChatContext must be used within <AiChatProvider>');
  return ctx;
}
