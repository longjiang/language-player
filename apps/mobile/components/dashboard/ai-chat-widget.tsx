import React, { useCallback } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { MessagesSquare } from 'lucide-react-native';
import { listAiChatConversations } from '@langplayer/api-client';
import type { AiChatConversation } from '@langplayer/shared';
import {
  conversationSubtitle,
  fallbackConversationTitle,
  sortConversations,
} from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { useT } from '@/hooks/use-t';
import { log } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { useScopedResource } from './use-scoped-resource';
import type { DashboardWidgetProps } from './widget-types';

/**
 * AI Chat — recent conversations, most recently updated first, with a short
 * subtitle (SPEC-146). Signed-out learners get sign-in, signed-in non-Pro
 * learners get the existing upgrade path, and only Pro loads conversation data.
 */
export function AiChatWidget({ refreshToken = 0, size }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const { isPro, loaded: subscriptionLoaded } = useSubscription();

  const signedIn = !authLoading && !!user;
  const userId = user?.id ?? null;
  // No conversations are requested unless the learner is signed in, the plan
  // check has settled and they are Pro.
  const canLoadConversations = signedIn && subscriptionLoaded && isPro;
  const scopeKey = canLoadConversations && userId ? `${userId}:${l2Lang.code}` : null;
  const conversationsPerPage = size?.rows === 2 ? 4 : 2;

  const loadConversations = useCallback(async (): Promise<AiChatConversation[]> => {
    const response = await listAiChatConversations(l2Lang.code);
    const conversations = sortConversations(response?.conversations ?? []);
    log('[LP Mobile] ai chat widget: conversations ready', {
      l2: l2Lang.code,
      count: conversations.length,
    });
    return conversations;
  }, [l2Lang.code]);

  const { items, loading, error, retry } = useScopedResource<AiChatConversation>({
    name: 'ai chat widget',
    scopeKey,
    load: loadConversations,
    refreshToken,
  });

  return (
    <DashboardWidgetShell
      id="ai-chat"
      title={t('title.ai_chat')}
      onTitlePress={() => router.push('/(tabs)/(vocab)/ai-chat' as any)}
      icon={MessagesSquare}
      bodyClassName="px-0.5"
    >
      {authLoading || (signedIn && !subscriptionLoaded) ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          message={t('msg.sign_in_to_ai_chat')}
          onSignIn={() => router.push('/login' as any)}
        />
      ) : !isPro ? (
        <WidgetMessage
          compact
          tone="gate"
          message={t('msg.ai_chat_pro_banner')}
          action={{ label: t('action.upgrade_to_pro'), onPress: () => router.push('/(tabs)/(me)/go-pro' as any) }}
        />
      ) : (loading && items.length === 0) ? (
        <WidgetSkeleton variant="lines" />
      ) : error ? (
        <WidgetErrorState compact message={t('msg.ai_chat_load_failed')} onRetry={retry} />
      ) : items.length > 0 ? (
        <WidgetCarousel
          items={items}
          stateKey={`ai-chat:${userId}:${l2Lang.code}`}
          ariaLabel={t('title.ai_chat')}
          itemsPerPage={conversationsPerPage}
          renderPage={(pageItems) => (
            <View className="h-full flex-col gap-1 px-1 py-1">
              {pageItems.map((conversation) => (
                <ConversationRow key={conversation.id} conversation={conversation} />
              ))}
            </View>
          )}
        />
      ) : (
        <WidgetMessage
          compact
          message={t('msg.ai_chat_empty_hint')}
          action={{ label: t('action.start_chat'), onPress: () => router.push('/(tabs)/(vocab)/ai-chat/new' as any) }}
        />
      )}
    </DashboardWidgetShell>
  );
}

function ConversationRow({ conversation }: { conversation: AiChatConversation }) {
  const ownTitle = conversation.title?.trim() ?? '';
  const title =
    ownTitle || fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const subtitle = conversationSubtitle(conversation);
  const label = ownTitle ? (subtitle ? `${title} — ${subtitle}` : title) : subtitle || title;
  return (
    <Pressable
      onPress={() => router.push(`/(tabs)/(vocab)/ai-chat/${conversation.id}` as any)}
      accessibilityRole="link"
      accessibilityLabel={label}
      className="min-h-0 flex-1 flex-row items-center gap-2 border-b border-border/60 px-2 py-0.5"
    >
      <ChatAvatar avatar={conversation.avatar} size={28} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-semibold leading-snug text-foreground" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-xs leading-snug text-muted-foreground" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
