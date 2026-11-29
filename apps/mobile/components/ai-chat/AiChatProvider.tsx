import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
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
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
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

/** AI Chat list state (SPEC-115) — mobile counterpart of the web provider. */
export function AiChatProvider({ children }: { children: React.ReactNode }) {
  const { l2Lang } = useLanguage();
  const { user } = useAuth();
  const userId = user?.id;
  const [conversations, setConversations] = useState<AiChatMirrorConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const persist = useCallback(
    (next: AiChatMirrorConversation[]) => {
      void writeAiChatMirror(l2Lang.code, next);
    },
    [l2Lang.code],
  );

  const refresh = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    try {
      const response = await listAiChatConversations(l2Lang.code);
      setConversations((prev) => {
        const merged = mergeConversationLists(prev, response.conversations);
        persist(merged);
        return merged;
      });
      log('[LP Mobile] ai chat list loaded', {
        l2: l2Lang.code,
        count: response.conversations.length,
      });
    } catch (err) {
      log('[LP Mobile] ai chat list failed', {
        l2: l2Lang.code,
        error: (err as Error)?.message ?? String(err),
      });
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [l2Lang.code, userId, persist]);

  useEffect(() => {
    if (!userId) {
      // Signed out: no request and no previous account's mirror.
      setConversations([]);
      setError(false);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const cached = await readAiChatMirror(l2Lang.code);
      if (cancelled) return;
      setConversations(cached);
      await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [l2Lang.code, userId, refresh]);

  const remove = useCallback(
    async (id: string) => {
      await deleteAiChatConversation(id);
      setConversations((prev) => {
        const next = prev.filter((conversation) => conversation.id !== id);
        persist(next);
        return next;
      });
    },
    [persist],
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
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const patchConversation = useCallback(
    (id: string, patch: Partial<AiChatConversation>) => {
      setConversations((prev) => {
        const next = sortConversations(
          prev.map((conversation) =>
            conversation.id === id ? { ...conversation, ...patch } : conversation,
          ),
        );
        persist(next);
        return next;
      });
    },
    [persist],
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
