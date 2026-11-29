import React from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { X } from 'lucide-react-native';
import type { AiChatConversation } from '@langplayer/shared';
import { fallbackConversationTitle } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { ICON_MUTED } from '@/lib/theme-colors';

/**
 * Full scene details for the conversation header (SPEC-115, mobile counterpart
 * of `chat-details.tsx`). The header truncates the scene; this sheet keeps the
 * complete situation and both roles reachable at any point.
 */
export function ChatDetailsModal({
  conversation,
  visible,
  onClose,
}: {
  conversation: AiChatConversation;
  visible: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const title =
    conversation.title ||
    fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const languagePair = `${l1Lang.name} → ${l2Lang.name}`;
  const created = new Date(conversation.createdAt).toLocaleDateString(l1Lang.code, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const rows = [
    { label: t('label.situation'), value: conversation.situation, pre: true },
    { label: t('label.you_play'), value: conversation.studentRole },
    { label: t('label.ai_plays'), value: conversation.aiRole },
    { label: t('label.language'), value: languagePair },
    { label: t('label.created'), value: created },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/40 px-6">
        <View className="max-h-[80%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
            <ChatAvatar avatar={conversation.avatar} size={44} />
            <View className="min-w-0 flex-1">
              <Text className="text-base font-semibold text-foreground" numberOfLines={1}>
                {title}
              </Text>
              <Text className="mt-0.5 text-xs text-muted-foreground">{languagePair}</Text>
            </View>
            <Pressable
              onPress={onClose}
              className="rounded p-1 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
              hitSlop={8}
            >
              <X size={18} color={ICON_MUTED} />
            </Pressable>
          </View>
          <ScrollView className="px-4 py-4" keyboardShouldPersistTaps="handled">
            {rows.map((row) => (
              <View key={row.label} className="mb-3">
                <Text className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {row.label}
                </Text>
                <Text
                  className="mt-1 text-sm text-foreground"
                  style={row.pre ? { lineHeight: 20 } : undefined}
                >
                  {row.value}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
