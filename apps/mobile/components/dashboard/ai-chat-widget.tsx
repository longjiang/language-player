import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { MessagesSquare } from 'lucide-react-native';
import type { AiChatConversation } from '@langplayer/shared';
import {
  conversationSubtitle,
  fallbackConversationTitle,
} from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { useT } from '@/hooks/use-t';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { AiChatProvider, useAiChatContext } from '@/components/ai-chat/AiChatProvider';
import { OfflinePreviewMessage, PreviewCue, useRemotePreviewAction } from './preview-state';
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
      ) : canLoadConversations ? (
        <AiChatProvider refreshToken={refreshToken}>
          <AiChatWidgetContent size={size} scope={JSON.stringify([userId, l2Lang.code])} />
        </AiChatProvider>
      ) : null}
    </DashboardWidgetShell>
  );
}

function AiChatWidgetContent({ size, scope }: Pick<DashboardWidgetProps, 'size'> & { scope: string }) {
  const t = useT();
  const { conversations, loading, error, offline, hasSnapshot, refresh } = useAiChatContext();
  if (loading && !hasSnapshot) return <WidgetSkeleton variant="lines" />;
  if (offline && !hasSnapshot) return <OfflinePreviewMessage />;
  if (error && !conversations.length) return <WidgetErrorState compact message={t('msg.ai_chat_load_failed')} onRetry={() => void refresh()} />;

  if (!conversations.length) {
    return (
      <WidgetMessage
        compact
        message={t('msg.ai_chat_empty_hint')}
        action={offline ? undefined : { label: t('action.start_chat'), onPress: () => router.push('/(tabs)/(vocab)/ai-chat/new' as any) }}
      />
    );
  }

  return (
    <>
      <PreviewCue saved={offline || error} />
      {error && !offline ? (
        <Pressable className="self-start px-2" accessibilityRole="button" onPress={() => void refresh()}>
          <Text className="text-xs text-primary">{t('action.retry')}</Text>
        </Pressable>
      ) : null}
      <WidgetCarousel
        items={conversations}
        stateKey={`ai-chat:${scope}`}
        ariaLabel={t('title.ai_chat')}
        itemsPerPage={size?.rows === 2 ? 4 : 2}
        renderPage={(pageItems) => (
          <View className="h-full flex-col gap-1 px-1 py-1">
            {pageItems.map((conversation) => (
              <ConversationRow key={conversation.id} conversation={conversation}
                requiresConnection={offline && conversation.messageCount > 0 && conversation.messages.length === 0} />
            ))}
          </View>
        )}
      />
    </>
  );
}

function ConversationRow({ conversation, requiresConnection }: {
  conversation: AiChatConversation;
  requiresConnection: boolean;
}) {
  const t = useT();
  const handleOpen = useRemotePreviewAction(requiresConnection);
  const ownTitle = conversation.title?.trim() ?? '';
  const title =
    ownTitle || fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const subtitle = conversationSubtitle(conversation);
  const label = ownTitle ? (subtitle ? `${title} — ${subtitle}` : title) : subtitle || title;
  return (
    <Pressable
      onPress={() => handleOpen(() => router.push(`/(tabs)/(vocab)/ai-chat/${conversation.id}` as any))}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={requiresConnection ? t('dashboard.online_preview_requires_connection') : undefined}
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
