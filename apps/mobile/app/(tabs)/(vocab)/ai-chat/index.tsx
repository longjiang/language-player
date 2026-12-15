import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MenuView } from '@/components/ui/menu-view';
import {
  ArrowLeft,
  MessageCircle,
  MoreVertical,
  Plus,
  Search,
} from 'lucide-react-native';
import type { AiChatMirrorConversation } from '@langplayer/shared';
import { conversationSubtitle, fallbackConversationTitle } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { ChatProGate } from '@/components/ai-chat/ChatProGate';
import { useAiChatContext } from '@/components/ai-chat/AiChatProvider';
import { ICON_MUTED, ICON_ON_PRIMARY, ICON_PRIMARY } from '@/lib/theme-colors';
import { relativeLabel } from '@/lib/ai-chat-format';
import { log } from '@/lib/logger';
import { writeAiChatDraft } from '@/lib/ai-chat-storage';

function HistoryRow({
  conversation,
  locale,
  onDelete,
  onDuplicate,
  onOpen,
}: {
  conversation: AiChatMirrorConversation;
  locale: string;
  onDelete: (conversation: AiChatMirrorConversation) => void;
  onDuplicate: (conversation: AiChatMirrorConversation) => void;
  onOpen: () => void;
}) {
  const t = useT();
  const title =
    conversation.title ||
    fallbackConversationTitle(conversation.aiRole, conversation.situation);

  return (
    <View className="flex-row items-start gap-2">
      <Pressable
        onPress={onOpen}
        className="min-w-0 flex-1 flex-row items-start gap-2.5 rounded-lg px-2 py-2.5 active:bg-muted"
        accessibilityRole="button"
      >
        <ChatAvatar avatar={conversation.avatar} size={36} />
        <View className="min-w-0 flex-1">
          <View className="flex-row items-baseline gap-2">
            <Text className="flex-1 text-sm font-medium text-foreground" numberOfLines={1}>
              {title}
            </Text>
            <Text className="shrink-0 text-[11px] text-muted-foreground">
              {relativeLabel(conversation.updatedAt, locale)}
            </Text>
          </View>
          <Text className="mt-0.5 text-xs text-muted-foreground" numberOfLines={1}>
            {conversationSubtitle(conversation)}
          </Text>
        </View>
      </Pressable>
      <MenuView
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === 'duplicate') onDuplicate(conversation);
          if (nativeEvent.event === 'delete') onDelete(conversation);
        }}
        actions={[
          {
            id: 'duplicate',
            title: t('action.new_chat_same_details'),
            image: Platform.OS === 'ios' ? 'plus' : undefined,
            imageColor: ICON_MUTED,
          },
          {
            id: 'delete',
            title: t('action.delete_conversation'),
            image: Platform.OS === 'ios' ? 'trash' : undefined,
            imageColor: ICON_PRIMARY,
            attributes: { destructive: true },
          },
        ]}
      >
        <Pressable
          className="items-center justify-center rounded-md px-1.5 py-1 active:bg-muted"
          accessibilityRole="button"
          accessibilityLabel={t('action.more')}
          hitSlop={8}
        >
          <MoreVertical size={18} color={ICON_MUTED} />
        </Pressable>
      </MenuView>
    </View>
  );
}

/** AI Chat history list (SPEC-115). */
export default function AiChatListScreen() {
  const t = useT();
  const router = useRouter();
  const { l1Lang, l2Lang } = useLanguage();
  const { isPro, loaded } = useSubscription();
  const { conversations, loading, error, refresh, remove } = useAiChatContext();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conversation) =>
      [
        conversation.title ?? '',
        conversation.aiRole,
        conversation.studentRole,
        conversation.situation,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [conversations, query]);

  const startFromConversation = (conversation: AiChatMirrorConversation) => {
    void (async () => {
      await writeAiChatDraft({
        l1Code: l1Lang.code,
        l2Code: l2Lang.code,
        situation: conversation.situation,
        studentRole: conversation.studentRole,
        aiRole: conversation.aiRole,
      });
      log('[LP Mobile] ai chat new draft from conversation', { id: conversation.id });
      router.push('/(tabs)/(vocab)/ai-chat/new' as any);
    })();
  };

  const confirmDelete = (conversation: AiChatMirrorConversation) => {
    Alert.alert(
      t('action.delete_conversation'),
      t('msg.delete_conversation_confirm'),
      [
        { text: t('action.cancel'), style: 'cancel' },
        {
          text: t('action.delete'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await remove(conversation.id);
                log('[LP Mobile] ai chat deleted', { id: conversation.id });
              } catch (err) {
                log('[LP Mobile] ai chat delete failed', {
                  id: conversation.id,
                  error: (err as Error)?.message ?? String(err),
                });
                Alert.alert(t('msg.ai_chat_delete_failed'));
              }
            })();
          },
        },
      ],
    );
  };

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }
  if (!isPro) return <ChatProGate />;

  return (
    <PageContainer maxWidth="3xl">
      <View className="flex-1">
        <View className="flex-row items-center gap-2 px-4 pb-2 pt-4">
          <Pressable
            onPress={() => router.back()}
            className="items-center justify-center rounded-md p-1.5 active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('action.back')}
            hitSlop={8}
          >
            <ArrowLeft size={20} color={ICON_MUTED} />
          </Pressable>
          <Text className="min-w-0 flex-1 text-xl font-semibold text-foreground">
            {t('title.ai_chat')}
          </Text>
          <Button
            size="sm"
            onPress={() => router.push('/(tabs)/(vocab)/ai-chat/new' as any)}
          >
            <Plus size={16} color={ICON_ON_PRIMARY} />
            <Text className={buttonTextClass('default')}>{t('action.new_chat')}</Text>
          </Button>
        </View>

        <View className="px-4 pb-2">
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder={t('msg.search_conversations')}
          />
        </View>

        {loading && conversations.length === 0 ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : error && conversations.length === 0 ? (
          <View className="flex-1 items-center justify-center gap-2 px-6">
            <Text className="text-center text-sm text-muted-foreground">
              {t('msg.ai_chat_load_failed')}
            </Text>
            <Button variant="link" onPress={() => void refresh()}>
              <Text className={buttonTextClass('link')}>{t('action.retry')}</Text>
            </Button>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <HistoryRow
                conversation={item}
                locale={l1Lang.code}
                onDelete={confirmDelete}
                onDuplicate={startFromConversation}
                onOpen={() =>
                  router.push(`/(tabs)/(vocab)/ai-chat/${item.id}` as any)
                }
              />
            )}
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 24 }}
            refreshing={loading}
            onRefresh={() => void refresh()}
            ListEmptyComponent={
              <View className="items-center gap-2 px-6 py-16">
                <View className="h-14 w-14 items-center justify-center rounded-full bg-muted">
                  {query.trim() ? (
                    <Search size={24} color={ICON_MUTED} />
                  ) : (
                    <MessageCircle size={26} color={ICON_MUTED} />
                  )}
                </View>
                <Text className="text-center text-sm text-muted-foreground">
                  {query.trim()
                    ? t('msg.ai_chat_no_results')
                    : `${t('msg.ai_chat_empty')} ${t('msg.ai_chat_empty_hint')}`}
                </Text>
              </View>
            }
          />
        )}
      </View>
    </PageContainer>
  );
}
