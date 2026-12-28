import { useStudySurface } from '@/lib/study-time';
/**
 * One AI Chat conversation: load it, stream the opener, send/act/retry, auto-scroll.
 *
 * Extracted from the `[conversationId]` route so the textbook's role-play panel (SPEC-095 C ➐)
 * can mount the same conversation over a task instead of at a URL — see ADR-0056. The route is
 * now a thin wrapper; `embedded` drops the in-view header (the host screen owns the title and
 * the close control) and turns a deleted conversation into a "start over" action rather than a
 * link away from the screen.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, RotateCcw, Send } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AiChatConversation, AiChatMessage } from '@langplayer/shared';
import {
  conversationSubtitle,
  fallbackConversationTitle,
  newClientMessageId,
} from '@langplayer/utils';
import { getAiChatConversation, useAiChatStream } from '@langplayer/api-client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { Pressable } from '@/components/ui/pressable';
import { KeyboardHeightSpacer } from '@/components/ui/keyboard-height-spacer';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { ChatMessage } from '@/components/ai-chat/ChatMessage';
import { ChatProGate } from '@/components/ai-chat/ChatProGate';
import { ProBanner } from '@/components/pro-banner';
import { ChatDetailsModal } from '@/components/ai-chat/ChatDetailsModal';
import { useAiChatContext } from '@/components/ai-chat/AiChatProvider';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { ICON_MUTED, ICON_ON_PRIMARY, PLACEHOLDER_COLOR } from '@/lib/theme-colors';
import { log } from '@/lib/logger';

type Kind = 'say' | 'action';

interface LastSend {
  text: string;
  kind: Kind;
  clientMessageId: string;
}

export function ChatConversationView({
  conversationId,
  embedded = false,
  onStartOver,
  onFeedback,
  feedbackLoading = false,
  feedbackError = null,
}: {
  conversationId: string;
  /**
   * True when the view is mounted inside another screen — the textbook's role-play panel
   * (SPEC-095 C ➐, ADR-0056). The route back to the history list would leave the task, so the
   * header row is dropped and the host screen owns the title and the close control.
   */
  embedded?: boolean;
  /** Embedded only: clears a stored conversation id whose conversation no longer exists. */
  onStartOver?: () => void;
  /** Embedded only: the host offers a report on this conversation (role-play task). */
  onFeedback?: () => void;
  feedbackLoading?: boolean;
  feedbackError?: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { l1Lang, l2Lang } = useLanguage();
  const { isPro, loaded } = useSubscription();
  const { conversations, cacheConversation, patchConversation, offline, loading: mirrorLoading } = useAiChatContext();

  const [conversation, setConversation] = useState<AiChatConversation | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  useStudySurface('conversation',l2Lang.code,!!conversation&&!loading&&!embedded);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<Kind>('say');

  const live = useAiChatStream({ fetchImpl: authenticatedFetch });
  const liveRef = useRef(live);
  liveRef.current = live;

  const openerStarted = useRef(false);
  const lastSendRef = useRef<LastSend | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const stickRef = useRef(true);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    setNotFound(false);
    try {
      const detail = await getAiChatConversation(conversationId);
      setConversation(detail.conversation);
      setMessages(detail.messages);
      cacheConversation({ ...detail.conversation, messages: detail.messages });
    } catch (err) {
      const code = (err as { message?: string })?.message;
      log('[LP Mobile] ai chat conversation load failed', {
        id: conversationId,
        error: code ?? String(err),
      });
      if (code === 'not_found') setNotFound(true);
      else setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [conversationId, cacheConversation]);

  useEffect(() => {
    openerStarted.current = false;
    lastSendRef.current = null;
    liveRef.current.reset();
    setSendError(null);
    if (offline) return;
    const cached = conversations.find((item) => item.id === conversationId);
    setConversation(cached ?? null);
    setMessages(cached?.messages ?? []);
    void loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, loadDetail, offline]);

  // A dashboard deep link can mount this reader before the asynchronous mobile
  // mirror hydrates. Keep the read-only transcript available as soon as it does.
  useEffect(() => {
    if (!offline || mirrorLoading) return;
    const cached = conversations.find((item) => item.id === conversationId);
    setNotFound(false);
    setConversation(cached ?? null);
    setMessages(cached?.messages ?? []);
    setLoading(false);
    setLoadError(!cached);
  }, [offline, mirrorLoading, conversations, conversationId]);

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
      kind?: Kind;
      clientMessageId?: string;
      retry?: boolean;
    }) => {
      setSendError(null);
      const result = await liveRef.current.send({ conversationId, ...input });
      if (result.error) {
        setSendError(result.error);
        log('[LP Mobile] ai chat turn failed', {
          id: conversationId,
          error: result.error,
        });
        return;
      }
      try {
        const detail = await getAiChatConversation(conversationId);
        // The server persists the turn before it closes the stream, so this
        // read must already contain it. Log the shape: if the stored reply ever
        // differs from the streamed one, this line is where it shows.
        log('[LP Mobile] ai chat turn re-read', {
          id: conversationId,
          messages: detail.messages.length,
          lastSegments: detail.messages[detail.messages.length - 1]?.segments.length ?? 0,
          streamedSegments: result.segments.length,
        });
        setConversation(detail.conversation);
        setMessages(detail.messages);
        cacheConversation({ ...detail.conversation, messages: detail.messages });
      } catch (err) {
        // Quietly keeping the streamed reply is what makes a vanished answer
        // invisible in the logs — say it happened, and with what.
        log('[LP Mobile] ai chat turn re-read failed — keeping the streamed reply', {
          id: conversationId,
          keptSegments: result.segments.length,
          error: (err as Error)?.message ?? String(err),
        });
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

  useEffect(() => {
    if (offline || loading || notFound || loadError || !conversation) return;
    if (messages.length > 0 || openerStarted.current) return;
    openerStarted.current = true;
    void runTurn({ opener: true });
  }, [offline, loading, notFound, loadError, conversation, messages.length, runTurn]);

  const send = () => {
    const value = text.trim();
    if (offline || !value || live.loading) return;
    const clientMessageId = newClientMessageId();
    lastSendRef.current = { text: value, kind, clientMessageId };
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        role: 'user',
        segments: [{ type: kind === 'action' ? 'action' : 'dialogue', text: value }],
        createdAt: Date.now(),
      },
    ]);
    setText('');
    setKind('say');
    void runTurn({ text: value, kind, clientMessageId });
  };

  const retry = () => {
    if (offline) return;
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

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }
  if (!isPro) return <ChatProGate />;

  if (notFound) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-background p-8">
        <Text className="text-center text-sm text-muted-foreground">
          {t('msg.ai_chat_not_found')}
        </Text>
        {embedded ? (
          // The stored id points at a conversation that has been deleted. Starting over clears
          // it, so the task's button goes back to Start Chat rather than resuming a dead id.
          onStartOver ? (
            <Pressable onPress={onStartOver}>
              <Text className="text-sm font-medium text-primary">{t('action.start_chat')}</Text>
            </Pressable>
          ) : null
        ) : (
          <Pressable onPress={() => router.replace('/(tabs)/(vocab)/ai-chat' as any)}>
            <Text className="text-sm font-medium text-primary">{t('action.back')}</Text>
          </Pressable>
        )}
      </View>
    );
  }

  if (loading || !effectiveConversation) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        {loadError ? (
          <View className="items-center gap-3">
            <Text className="text-sm text-muted-foreground">
              {t(offline ? 'dashboard.offline_preview_unavailable' : 'msg.ai_chat_load_failed')}
            </Text>
            {!offline ? (
              <Pressable onPress={() => void loadDetail()}>
                <Text className="text-sm font-medium text-primary">{t('action.retry')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  }

  const title =
    effectiveConversation.title ||
    fallbackConversationTitle(effectiveConversation.aiRole, effectiveConversation.situation);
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
    <View className="flex-1">
      {!embedded && (
        <View className="flex-row items-center gap-2 border-b border-border bg-background px-3 py-2">
          <Pressable
            onPress={() => router.back()}
            className="items-center justify-center rounded-md p-1.5 active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('action.back')}
            hitSlop={8}
          >
            <ArrowLeft size={20} color={ICON_MUTED} />
          </Pressable>
          <Pressable
            onPress={() => setDetailsOpen(true)}
            className="min-w-0 flex-1 flex-row items-center gap-2 rounded-md active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('title.conversation_details')}
          >
            <ChatAvatar avatar={effectiveConversation.avatar} size={36} />
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>
                {title}
              </Text>
              <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                {conversationSubtitle(effectiveConversation)}
              </Text>
            </View>
          </Pressable>
        </View>
      )}

      <ChatDetailsModal
        conversation={effectiveConversation}
        visible={detailsOpen}
        onClose={() => setDetailsOpen(false)}
      />

      <ScrollView
        ref={scrollRef}
        className="min-h-0 flex-1 bg-background"
        onLayout={() => {
          if (stickRef.current) scrollRef.current?.scrollToEnd({ animated: false });
        }}
        contentContainerStyle={{ padding: 12, paddingBottom: 20 }}
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          stickRef.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
        }}
        scrollEventThrottle={16}
        onContentSizeChange={() => {
          if (stickRef.current) scrollRef.current?.scrollToEnd({ animated: true });
        }}
      >
        <View className="gap-3">
          {messages.map((message, index) => (
            <ChatMessage
              key={message.id}
              message={message}
              next={messages[index + 1] ?? liveMessage ?? undefined}
              avatar={effectiveConversation.avatar}
              l1Code={l1Lang.code}
              l2Code={l2Lang.code}
            />
          ))}
          {liveMessage && (
            <ChatMessage
              message={liveMessage}
              avatar={effectiveConversation.avatar}
              l1Code={l1Lang.code}
              l2Code={l2Lang.code}
              streaming={live.loading}
            />
          )}
          {sendError &&
            (sendError === 'pro_required' ? (
              <ProBanner reason={t('msg.ai_chat_pro_banner')} />
            ) : (
              <View className="items-start gap-2 rounded-lg border border-border bg-muted/40 p-3">
                <Text className="text-sm text-muted-foreground">
                  {sendError === 'rate_limited'
                    ? t('msg.ai_chat_rate_limited')
                    : sendError === 'conversation_full'
                      ? t('msg.ai_chat_full')
                      : t('msg.ai_chat_reply_failed')}
                </Text>
                <Pressable onPress={retry} className="flex-row items-center gap-1.5">
                  <RotateCcw size={14} color={ICON_MUTED} />
                  <Text className="text-sm font-medium text-primary">{t('action.retry')}</Text>
                </Pressable>
              </View>
            ))}
        </View>
      </ScrollView>

      <View
        className="border-t border-border bg-background px-3 pt-2"
        style={{ paddingBottom: Math.max(12, insets.bottom) }}
      >
        <View className="mb-2 flex-row items-center gap-1.5">
          {(['say', 'action'] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => setKind(value)}
              className={`rounded-full px-2.5 py-1 ${
                kind === value ? 'bg-primary' : 'active:bg-muted'
              }`}
              accessibilityRole="button"
              accessibilityState={{ selected: kind === value }}
            >
              <Text
                className={
                  kind === value
                    ? 'text-xs font-medium text-primary-foreground'
                    : 'text-xs font-medium text-muted-foreground'
                }
              >
                {value === 'say' ? t('action.say') : t('action.do')}
              </Text>
            </Pressable>
          ))}
          {onFeedback && (
            <Pressable
              onPress={onFeedback}
              disabled={offline || feedbackLoading}
              className={`ml-auto rounded-full px-2.5 py-1 ${
                feedbackLoading ? 'opacity-50' : 'active:bg-muted'
              }`}
              accessibilityRole="button"
              accessibilityLabel={t('action.corrective_feedback')}
            >
              {feedbackLoading ? (
                <ActivityIndicator size="small" color={ICON_MUTED} />
              ) : (
                <Text className="text-xs font-medium text-muted-foreground">
                  {t('action.corrective_feedback')}
                </Text>
              )}
            </Pressable>
          )}
        </View>
        {feedbackError ? (
          <Text className="mb-1 text-xs text-destructive">{feedbackError}</Text>
        ) : null}
        <View className="flex-row items-end gap-2">
          <TextInput
            value={text}
            editable={!offline}
            onChangeText={setText}
            multiline
            testID="ai-chat-composer"
            className="min-h-10 flex-1 rounded-2xl border border-border bg-background px-3 py-2 text-sm text-foreground"
            placeholder={
              offline ? t('dashboard.online_preview_requires_connection') : kind === 'action'
                ? t('placeholder.ai_chat_action')
                : t('placeholder.ai_chat_message', { l2: l2Lang.name })
            }
            placeholderTextColor={PLACEHOLDER_COLOR}
            style={{ maxHeight: 112 }}
          />
          <Pressable
            onPress={send}
            disabled={offline || live.loading || !text.trim()}
            className={`h-10 w-10 items-center justify-center rounded-full bg-primary ${
              offline || live.loading || !text.trim() ? 'opacity-50' : ''
            }`}
            accessibilityRole="button"
            accessibilityLabel={t('action.send')}
            testID="ai-chat-send"
          >
            {live.loading ? (
              <ActivityIndicator size="small" color={ICON_ON_PRIMARY} />
            ) : (
              <Send size={16} color={ICON_ON_PRIMARY} />
            )}
          </Pressable>
        </View>
      </View>
      <KeyboardHeightSpacer />
    </View>
  );
}
