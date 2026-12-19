import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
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

import { useEffectiveOffline } from '@/contexts/SyncStatusContext';

interface AiChatContextValue {
  conversations: AiChatMirrorConversation[];
  loading: boolean;
  error: boolean;
  hasSnapshot: boolean;
  offline: boolean;
  refresh: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  cacheConversation: (detail: AiChatConversationDetail) => void;
  patchConversation: (id: string, patch: Partial<AiChatConversation>) => void;
}

const AiChatContext = createContext<AiChatContextValue | null>(null);

/** SPEC-115: all readers, including Dashboard, use the same owned L2 mirror. */
export function AiChatProvider({ children, refreshToken = 0 }: { children: React.ReactNode; refreshToken?: number }) {
  const { l2Lang } = useLanguage();
  const { user, loading: waiting } = useAuth();
  const owner = !waiting ? user?.id : undefined;
  const offline = useEffectiveOffline();
  const l2Code = l2Lang.code;
  // Remount on an account/language transition so a previous view's state
  // cannot render under the new session while a passive effect is pending.
  return (
    <AiChatScope key={JSON.stringify([owner, l2Code])} owner={owner} l2Code={l2Code}
      waiting={waiting} offline={offline} refreshToken={refreshToken}>
      {children}
    </AiChatScope>
  );
}

function AiChatScope({ children, owner, l2Code, waiting, offline, refreshToken }: {
  children: React.ReactNode;
  owner: string | undefined;
  l2Code: string;
  waiting: boolean;
  offline: boolean;
  refreshToken: number;
}) {
  const [conversations, setConversations] = useState<AiChatMirrorConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const mounted = useRef(false);
  const sequence = useRef(0);
  const values = useRef<AiChatMirrorConversation[]>([]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current += 1;
    };
  }, []);

  const apply = useCallback((next: AiChatMirrorConversation[], persist: boolean) => {
    if (!owner || !mounted.current) return;
    values.current = next;
    setConversations(next);
    setHasSnapshot(true);
    if (persist) { void writeAiChatMirror(l2Code, owner, next); }
  }, [l2Code, owner]);

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    const valid = () => mounted.current && request === sequence.current;
    if (!owner || waiting) {
      setLoading(waiting);
      return;
    }

    setLoading(true);
    setError(false);
    try {
      const cached = await readAiChatMirror(l2Code, owner);
      if (!valid()) return;
      if (cached !== null && values.current.length === 0) apply(cached, false);
      if (offline) return;

      const response = await listAiChatConversations(l2Code);
      if (!valid()) return;
      const verifiedLegacy = await readAiChatMirror(l2Code, owner, true);
      if (!valid()) return;
      // The authorized server list owns membership. In particular, legacy
      // ownerless rows can only contribute message bodies for an exact ID
      // present in this authenticated list, not render their own metadata.
      const known = new Map((verifiedLegacy ?? []).map((item) => [item.id, item]));
      for (const item of values.current) {
        const disk = known.get(item.id);
        // An already-open reader may have saved newer messages while this
        // dashboard request waited; never replace a real body with a title row.
        const sentAt = item.messages[item.messages.length - 1]?.createdAt ?? -1;
        const diskSentAt = disk?.messages[disk.messages.length - 1]?.createdAt ?? -1;
        if (!disk || sentAt > diskSentAt ||
            (sentAt === diskSentAt && item.messages.length > disk.messages.length)) {
          known.set(item.id, item);
        }
      }
      apply(mergeConversationLists([...known.values()], response.conversations), true);
      log('[LP Mobile] ai chat list loaded', { l2: l2Code, count: response.conversations.length });
    } catch (err) {
      if (!valid()) return;
      log('[LP Mobile] ai chat list failed', { l2: l2Code, error: (err as Error)?.message ?? String(err) });
      setError(true);
    } finally {
      if (valid()) setLoading(false);
    }
  }, [owner, waiting, offline, l2Code, apply]);

  useEffect(() => {
    void refresh();
    return () => { sequence.current += 1; };
  }, [refresh, refreshToken]);

  const remove = useCallback(async (id: string) => {
    if (!owner || offline) return;
    await deleteAiChatConversation(id);
    if (mounted.current) apply(values.current.filter((conversation) => conversation.id !== id), true);
  }, [owner, offline, apply]);

  const cacheConversation = useCallback((detail: AiChatConversationDetail) => {
    if (!owner || detail.l2Code !== l2Code) return;
    const { messages, ...conversation } = detail;
    const cached = { ...conversation, messageCount: messages.length, messages };
    apply(sortConversations([cached, ...values.current.filter((item) => item.id !== detail.id)]), true);
  }, [owner, l2Code, apply]);

  const patchConversation = useCallback((id: string, patch: Partial<AiChatConversation>) => {
    if (!owner) return;
    apply(sortConversations(values.current.map((conversation) =>
      conversation.id === id ? { ...conversation, ...patch } : conversation,
    )), true);
  }, [owner, apply]);

  const value = useMemo(() => ({
    conversations, loading, error, hasSnapshot, offline, refresh, remove, cacheConversation, patchConversation,
  }), [conversations, loading, error, hasSnapshot, offline, refresh, remove, cacheConversation, patchConversation]);

  return <AiChatContext.Provider value={value}>{children}</AiChatContext.Provider>;
}

export function useAiChatContext(): AiChatContextValue {
  const ctx = useContext(AiChatContext);
  if (!ctx) throw new Error('useAiChatContext must be used within <AiChatProvider>');
  return ctx;
}
