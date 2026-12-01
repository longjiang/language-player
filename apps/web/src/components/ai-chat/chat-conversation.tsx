'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, RotateCcw } from 'lucide-react';
import type {
  AiChatConversation,
  AiChatConversationDetail,
  AiChatMessage,
} from '@langplayer/shared';
import {
  conversationSubtitle,
  fallbackConversationTitle,
  newClientMessageId,
} from '@langplayer/utils';
import {
  getAiChatConversation,
  useAiChatStream,
} from '@langplayer/api-client';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log } from '@/lib/logger';
import { languageName } from '@/lib/language-data';
import { ChatMessage } from '@/components/ai-chat/chat-message';
import { ChatComposer, type AiChatMessageKind } from '@/components/ai-chat/chat-composer';
import { ChatAvatar } from '@/components/ai-chat/chat-avatar';
import { ChatProGate } from '@/components/ai-chat/chat-pro-gate';
import { ChatDetailsDialog } from '@/components/ai-chat/chat-details';
import { useAiChatContext } from '@/components/ai-chat/ai-chat-provider';

interface LastSend {
  text: string;
  kind: AiChatMessageKind;
  clientMessageId: string;
}

/**
 * One conversation: load, stream the opener, send/act/retry, auto-scroll.
 *
 * `embedded` is for the textbook's role-play panel (SPEC-095 C ➐, ADR-0056), which mounts this
 * component inside a full-screen dialog over a task instead of at `/ai-chat/<id>`: the back
 * link to the history list would leave the task, and a conversation deleted elsewhere needs a
 * way back to "start a new chat" rather than a dead end. Nothing else differs — the same
 * streaming, the same segments, the same actions.
 */
export function ChatConversation({
  conversationId,
  embedded = false,
  onStartOver,
  onFeedback,
  feedbackLoading = false,
  feedbackError = null,
}: {
  conversationId: string;
  embedded?: boolean;
  /** Embedded only: clears a stored conversation id whose conversation no longer exists. */
  onStartOver?: () => void;
  /** Embedded only: the host offers a report on this conversation (role-play task). */
  onFeedback?: () => void;
  feedbackLoading?: boolean;
  feedbackError?: string | null;
}) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const router = useRouter();
  const { conversations, cacheConversation, patchConversation } = useAiChatContext();

  const [conversation, setConversation] = useState<AiChatConversation | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const live = useAiChatStream({ fetchImpl: authenticatedFetch });
  const liveRef = useRef(live);
  liveRef.current = live;

  const openerStarted = useRef(false);
  const lastSendRef = useRef<LastSend | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const loadDetail = useCallback(
    async (showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      setLoadError(false);
      setNotFound(false);
      try {
        const detail = await getAiChatConversation(conversationId);
        setConversation(detail.conversation);
        setMessages(detail.messages);
        cacheConversation({ ...detail.conversation, messages: detail.messages });
      } catch (err) {
        const code = (err as { message?: string })?.message;
        log('[LP Web] ai chat conversation load failed', {
          id: conversationId,
          error: code ?? String(err),
        });
        if (code === 'not_found') setNotFound(true);
        else setLoadError(true);
      } finally {
        setLoading(false);
      }
    },
    [conversationId, cacheConversation],
  );

  useEffect(() => {
    openerStarted.current = false;
    lastSendRef.current = null;
    liveRef.current.reset();
    setSendError(null);
    const cached = conversations.find((item) => item.id === conversationId);
    setConversation(cached ?? null);
    setMessages(cached?.messages ?? []);
    void loadDetail(true);
    // The provider list is intentionally not a dependency: caching a detail
    // updates it, and re-running this effect would refetch in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, loadDetail]);

  const effectiveConversation = useMemo(
    () =>
      conversation
        ? {
            ...conversation,
            title: conversation.title ?? live.title,
            avatar: conversation.avatar ?? live.avatar,
          }
        : null,
    [conversation, live.title, live.avatar],
  );

  const runTurn = useCallback(
    async (input: {
      opener?: boolean;
      text?: string;
      kind?: AiChatMessageKind;
      clientMessageId?: string;
      retry?: boolean;
    }) => {
      setSendError(null);
      const result = await liveRef.current.send({
        conversationId,
        ...input,
      });

      if (result.error) {
        setSendError(result.error);
        log('[LP Web] ai chat turn failed', {
          id: conversationId,
          error: result.error,
        });
        return;
      }

      try {
        const detail = await getAiChatConversation(conversationId);
        setConversation(detail.conversation);
        setMessages(detail.messages);
        cacheConversation({ ...detail.conversation, messages: detail.messages });
      } catch {
        // The turn persisted but the follow-up read failed: keep the streamed
        // segments locally so the reply is not lost, and patch metadata.
        if (result.segments.length > 0) {
          setMessages((prev) => [
            ...prev,
            {
              id: `local-${Date.now()}`,
              role: 'assistant',
              segments: result.segments,
              createdAt: Date.now(),
            },
          ]);
        }
        if (result.title || result.avatar) {
          setConversation((prev) =>
            prev
              ? {
                  ...prev,
                  title: result.title ?? prev.title,
                  avatar: result.avatar ?? prev.avatar,
                }
              : prev,
          );
          patchConversation(conversationId, {
            title: result.title ?? undefined,
            avatar: result.avatar ?? undefined,
          });
        }
      } finally {
        liveRef.current.reset();
      }
    },
    [conversationId, cacheConversation, patchConversation],
  );

  // The AI opens the conversation: a new conversation has no messages, so the
  // conversation screen streams the greeting once, then never again.
  useEffect(() => {
    if (loading || notFound || loadError || !conversation) return;
    if (messages.length > 0 || openerStarted.current) return;
    openerStarted.current = true;
    void runTurn({ opener: true });
  }, [loading, notFound, loadError, conversation, messages.length, runTurn]);

  useEffect(() => {
    if (!stickRef.current) return;
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, live.segments, sendError]);

  const send = (text: string, kind: AiChatMessageKind) => {
    const clientMessageId = newClientMessageId();
    lastSendRef.current = { text, kind, clientMessageId };
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        role: 'user',
        segments: [
          { type: kind === 'action' ? 'action' : 'dialogue', text },
        ],
        createdAt: Date.now(),
      },
    ]);
    void runTurn({ text, kind, clientMessageId });
  };

  const retry = () => {
    const last = lastSendRef.current;
    if (!last) {
      void runTurn({ opener: true });
      return;
    }
    void runTurn({
      retry: true,
      text: last.text,
      kind: last.kind,
      clientMessageId: last.clientMessageId,
    });
  };

  if (notFound) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">{t('msg.ai_chat_not_found')}</p>
        {embedded ? (
          // The stored id points at a conversation that has been deleted. Starting over clears
          // it, so the task's button goes back to Start Chat instead of resuming a dead id.
          onStartOver ? (
            <button
              type="button"
              onClick={onStartOver}
              className="text-sm font-medium text-primary hover:underline"
            >
              {t('action.start_chat')}
            </button>
          ) : null
        ) : (
          <Link
            href={`/${l1.code}/${l2.code}/ai-chat`}
            className="text-sm font-medium text-primary hover:underline"
          >
            {t('action.back')}
          </Link>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadError || !effectiveConversation) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">{t('msg.ai_chat_load_failed')}</p>
        <button
          type="button"
          onClick={() => void loadDetail(true)}
          className="text-sm font-medium text-primary hover:underline"
        >
          {t('action.retry')}
        </button>
      </div>
    );
  }

  const title =
    effectiveConversation.title ||
    fallbackConversationTitle(
      effectiveConversation.aiRole,
      effectiveConversation.situation,
    );
  const liveMessage: AiChatMessage | null =
    live.loading || live.segments.length > 0
      ? {
          id: 'live',
          role: 'assistant',
          segments: live.segments,
          createdAt: Date.now(),
        }
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Embedded (the textbook's role-play panel) the host screen owns the title, the close
          control and the scene — so this header would be a second one, and its back link would
          leave the task. The character's face is still in its dialogue bubbles. */}
      {!embedded && (
        <div className="flex shrink-0 items-center gap-3 border-b border-border p-3">
          <Link
            href={`/${l1.code}/${l2.code}/ai-chat`}
            aria-label={t('action.back')}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            title={t('title.conversation_details')}
            aria-label={t('title.conversation_details')}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChatAvatar avatar={effectiveConversation.avatar} size={40} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-semibold text-foreground">{title}</h1>
              <p className="truncate text-xs text-muted-foreground">
                {conversationSubtitle(effectiveConversation)}
              </p>
            </div>
          </button>
        </div>
      )}

      {!embedded && (
        <ChatDetailsDialog
          conversation={effectiveConversation}
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
        />
      )}

      <div
        ref={scrollRef}
        onScroll={() => {
          const element = scrollRef.current;
          if (!element) return;
          stickRef.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto p-3"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          {messages.map((message, index) => (
            <ChatMessage
              key={message.id}
              message={message}
              next={messages[index + 1] ?? liveMessage ?? undefined}
              avatar={effectiveConversation.avatar}
              l1Code={l1.code}
              l2Code={l2.code}
            />
          ))}
          {liveMessage && (
            <ChatMessage
              message={liveMessage}
              avatar={effectiveConversation.avatar}
              l1Code={l1.code}
              l2Code={l2.code}
              streaming={live.loading}
            />
          )}
          {sendError && (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <p className="text-muted-foreground">
                {sendError === 'pro_required'
                  ? t('msg.ai_chat_pro_title')
                  : sendError === 'rate_limited'
                    ? t('msg.ai_chat_rate_limited')
                    : sendError === 'conversation_full'
                      ? t('msg.ai_chat_full')
                      : t('msg.ai_chat_reply_failed')}
              </p>
              {sendError === 'pro_required' ? (
                <ChatProGate />
              ) : (
                <button
                  type="button"
                  onClick={retry}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('action.retry')}
                </button>
              )}
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <ChatComposer
        onFeedback={onFeedback}
        feedbackLoading={feedbackLoading}
        feedbackError={feedbackError}
        onSend={send}
        disabled={live.loading}
        l2Name={languageName(l2.code, l1.code)}
      />
    </div>
  );
}
