import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, ArrowUpDown, Sparkles } from 'lucide-react-native';
import {
  AUTOFILL_SITUATION_RESERVE,
  MAX_ROLE_CHARS,
  MAX_SITUATION_CHARS,
  MIN_AUTOFILL_SITUATION_CHARS,
  MIN_SITUATION_CHARS,
  appendSituationDetails,
} from '@langplayer/utils';
import {
  createAiChatConversation,
  getAiChatSituationDetails,
} from '@langplayer/api-client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { PageContainer } from '@/components/layout/PageContainer';
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Pressable } from '@/components/ui/pressable';
import { ChatProGate } from '@/components/ai-chat/ChatProGate';
import { ICON_MUTED, ICON_ON_PRIMARY, PLACEHOLDER_COLOR } from '@/lib/theme-colors';
import { log } from '@/lib/logger';
import { clearAiChatDraft, readAiChatDraft } from '@/lib/ai-chat-storage';
import { ProBanner } from '@/components/pro-banner';

/** Failure code kept in state so the banner/error copy is chosen at render time. */
type NewChatError = 'pro_required' | 'situation_full' | 'auto_fill_failed' | 'start_failed';

export default function NewAiChatScreen() {
  const t = useT();
  const router = useRouter();
  const { l1Lang, l2Lang } = useLanguage();
  const { isPro, loaded } = useSubscription();

  const [situation, setSituation] = useState('');
  const [studentRole, setStudentRole] = useState('');
  const [aiRole, setAiRole] = useState('');
  const [autoFilling, setAutoFilling] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<NewChatError | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const draft = await readAiChatDraft(l1Lang.code, l2Lang.code);
      if (cancelled || !draft) return;
      setSituation(draft.situation);
      setStudentRole(draft.studentRole);
      setAiRole(draft.aiRole);
      await clearAiChatDraft();
      log('[LP Mobile] ai chat draft applied', {
        situationChars: draft.situation.length,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [l1Lang.code, l2Lang.code]);

  const remaining = MAX_SITUATION_CHARS - situation.length;
  const canAutoFill =
    situation.trim().length >= MIN_AUTOFILL_SITUATION_CHARS &&
    remaining >= AUTOFILL_SITUATION_RESERVE &&
    !autoFilling &&
    !starting;
  const canStart =
    situation.trim().length >= MIN_SITUATION_CHARS &&
    studentRole.trim().length >= 1 &&
    studentRole.trim().length <= MAX_ROLE_CHARS &&
    aiRole.trim().length >= 1 &&
    aiRole.trim().length <= MAX_ROLE_CHARS &&
    !starting;

  const autoFill = async () => {
    if (!canAutoFill) return;
    setAutoFilling(true);
    setError(null);
    try {
      const response = await getAiChatSituationDetails({
        situation,
        l1Code: l1Lang.code,
        l2Code: l2Lang.code,
      });
      setSituation((current) => appendSituationDetails(current, response.details));
      if (response.studentRole) {
        setStudentRole((current) => (current.trim() ? current : response.studentRole!));
      }
      if (response.aiRole) {
        setAiRole((current) => (current.trim() ? current : response.aiRole!));
      }
      log('[LP Mobile] ai chat situation details added', {
        added: response.details.length,
        studentRole: Boolean(response.studentRole),
        aiRole: Boolean(response.aiRole),
      });
    } catch (err) {
      const code = (err as { message?: string })?.message;
      setError(code === 'situation_full' ? 'situation_full' : 'auto_fill_failed');
    } finally {
      setAutoFilling(false);
    }
  };

  const swapRoles = () => {
    setStudentRole(aiRole);
    setAiRole(studentRole);
  };

  const start = async () => {
    if (!canStart) return;
    setStarting(true);
    setError(null);
    try {
      const response = await createAiChatConversation({
        situation: situation.trim(),
        studentRole: studentRole.trim(),
        aiRole: aiRole.trim(),
        l1Code: l1Lang.code,
        l2Code: l2Lang.code,
      });
      router.replace(`/(tabs)/(vocab)/ai-chat/${response.conversation.id}` as any);
    } catch (err) {
      const code = (err as { message?: string })?.message;
      setError(code === 'pro_required' ? 'pro_required' : 'start_failed');
      setStarting(false);
    }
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
        <Text className="text-xl font-semibold text-foreground">{t('action.new_chat')}</Text>
      </View>

      <KeyboardAwareScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('label.situation')}
        </Text>
        <Textarea
          value={situation}
          onChangeText={setSituation}
          placeholder={t('placeholder.ai_chat_situation')}
          placeholderTextColor={PLACEHOLDER_COLOR}
          maxLength={MAX_SITUATION_CHARS}
          className="min-h-24"
        />
        <Pressable
          onPress={() => void autoFill()}
          disabled={!canAutoFill}
          className={`mt-2 flex-row items-center gap-2 self-start rounded-md border border-border bg-background px-2.5 py-2 active:bg-muted ${canAutoFill ? '' : 'opacity-50'}`}
          accessibilityRole="button"
        >
          {autoFilling ? (
            <ActivityIndicator size="small" color={ICON_MUTED} />
          ) : (
            <Sparkles size={14} color={ICON_MUTED} />
          )}
          <Text className="text-xs font-medium text-foreground">
            {autoFilling
              ? t('msg.ai_chat_auto_fill_adding')
              : t('action.auto_fill_more_details')}
          </Text>
        </Pressable>
        <View className="mt-1 flex-row items-start justify-between gap-3">
          <Text className="flex-1 text-xs text-muted-foreground">
            {t('msg.ai_chat_auto_fill_hint')}
          </Text>
          <Text className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {situation.length}/{MAX_SITUATION_CHARS}
          </Text>
        </View>

        <Text className="mb-1.5 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('label.you_play')}
        </Text>
        <Input
          value={studentRole}
          onChangeText={setStudentRole}
          placeholder={t('placeholder.ai_chat_you_play')}
          placeholderTextColor={PLACEHOLDER_COLOR}
          maxLength={MAX_ROLE_CHARS}
        />

        <View className="mt-3 flex-row justify-center">
          <Pressable
            onPress={swapRoles}
            className="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('action.swap_roles')}
          >
            <ArrowUpDown size={14} color={ICON_MUTED} />
            <Text className="text-xs font-medium text-foreground">
              {t('action.swap_roles')}
            </Text>
          </Pressable>
        </View>

        <Text className="mb-1.5 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('label.ai_plays')}
        </Text>
        <Input
          value={aiRole}
          onChangeText={setAiRole}
          placeholder={t('placeholder.ai_chat_ai_plays')}
          placeholderTextColor={PLACEHOLDER_COLOR}
          maxLength={MAX_ROLE_CHARS}
        />

        <Text className="mt-5 text-sm text-muted-foreground">
          {t('msg.ai_chat_form_hint', { l2: l2Lang.name })}
        </Text>

        {error === 'pro_required' ? (
          <View className="mt-3">
            <ProBanner reason={t('msg.ai_chat_pro_banner')} />
          </View>
        ) : error ? (
          <Text className="mt-3 text-sm text-destructive">
            {error === 'situation_full'
              ? t('msg.ai_chat_situation_full')
              : error === 'auto_fill_failed'
                ? t('msg.ai_chat_auto_fill_failed')
                : t('msg.ai_chat_start_failed')}
          </Text>
        ) : null}

        <Button
          className={`mt-6 ${canStart ? '' : 'opacity-50'}`}
          onPress={() => void start()}
          disabled={!canStart}
        >
          {starting && <ActivityIndicator size="small" color={ICON_ON_PRIMARY} />}
          <Text className={buttonTextClass('default')}>
            {starting ? t('msg.ai_chat_starting') : t('action.start_chat')}
          </Text>
        </Button>
      </KeyboardAwareScrollView>
    </PageContainer>
  );
}
