import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FilePenLine, MessageCircle, RotateCcw, X } from 'lucide-react-native';
import {
  emphasisRanges,
  roleplayRequirementsReady,
  roleplaySituation,
  type RoleplayChatSpec,
  type RoleplayStimulus,
} from '@langplayer/textbooks';
import { createAiChatConversation, getAiChatConversation } from '@langplayer/api-client';
import { chatTurnsFromMessages, type CorrectiveFeedbackSource } from '@langplayer/utils';
import { TokenizedText } from '@/components/TokenizedText';
import { AiChatProvider } from '@/components/ai-chat/AiChatProvider';
import { ChatConversationView } from '@/components/ai-chat/ChatConversationView';
import { ChatProGate } from '@/components/ai-chat/ChatProGate';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log, logerr } from '@/lib/logger';
import { useTextbookTask } from './task-provider';
import { useBlankDraft } from './use-blank-draft';
import { CorrectiveFeedbackDialog } from '@/components/reader/CorrectiveFeedbackDialog';

/**
 * The role-play task (C ➐), and the AI Chat conversation it opens.
 *
 * The workbook pairs two students; here the AI takes the partner's seat, so this is
 * [AI Chat](SPEC-115) with the scene handed to it — not a second chat. The decisions behind
 * that are recorded in [ADR-0056], and what this component owns is the seam:
 *
 *  - **The scene is built from the three requirements** (`roleplaySituation`), so the
 *    conversation contains what the student typed rather than a sentence an author guessed.
 *  - **Start Chat is disabled until all three are answered**, the rule AI Chat's own form
 *    applies: a scene with no place and no destination gives the narration nothing to work
 *    with, and the create endpoint rejects a situation shorter than 10 characters.
 *  - **The chat opens in a full-screen panel over the task** with no new-chat form and no
 *    history list — the scene and both roles are already decided. Closing it returns to the
 *    task, which is why the button then reads **Resume Chat**.
 *  - **The conversation's id is a task response** (a `chat` blank), so Resume survives closing
 *    the task, reloading, and opening the task on the student's other device.
 *  - **Nothing is graded.** The task completes with Mark as complete; the conversation is
 *    ordinary AI Chat history and is deleted from there.
 */
export function Roleplay({ stimulus }: { stimulus: RoleplayStimulus }) {
  const ctx = useTextbookTask()!;
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();
  const { isPro, loaded } = useSubscription();
  const showTranslation = getL2(l2Lang.code).display.translation;

  const getResponses = useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]);
  const responses = useSyncExternalStore(ctx.store.subscribe, getResponses, getResponses);
  const ready = roleplayRequirementsReady(stimulus, responses);

  const instructions = useInstructionTranslation(
    stimulus.instructions ?? '',
    l1Lang.code,
    l2Lang.code,
    showTranslation && Boolean(stimulus.instructions),
  );
  const note = useInstructionTranslation(
    stimulus.note ?? '',
    l1Lang.code,
    l2Lang.code,
    showTranslation && Boolean(stimulus.note),
  );

  /** The chat whose panel is open, by spec id. */
  const [openChat, setOpenChat] = useState<RoleplayChatSpec | null>(null);
  /** The report being shown (null = closed), and the chat it is loading for. */
  const [feedbackSource, setFeedbackSource] = useState<CorrectiveFeedbackSource | null>(null);
  const [feedbackLoadingId, setFeedbackLoadingId] = useState<string | null>(null);
  const [feedbackErrorId, setFeedbackErrorId] = useState<string | null>(null);

  /**
   * Load the conversation and report on it. The full transcript is context; the
   * shared chat prompt corrects only the learner's turns (SPEC-122 § Tasks).
   */
  const openFeedback = useCallback(
    async (chat: RoleplayChatSpec, conversationId: string) => {
      setFeedbackLoadingId(chat.id);
      setFeedbackErrorId(null);
      try {
        const detail = await getAiChatConversation(conversationId);
        setFeedbackSource({
          kind: 'chat',
          turns: chatTurnsFromMessages(detail.messages),
          situation: detail.conversation.situation,
          studentRole: detail.conversation.studentRole,
          aiRole: detail.conversation.aiRole,
        });
      } catch (error) {
        logerr(
          `[LP Mobile] roleplay feedback: could not load conversation ${conversationId}: ${
            error instanceof Error ? error.stack ?? error.message : String(error)
          }`,
        );
        setFeedbackErrorId(chat.id);
      } finally {
        setFeedbackLoadingId(null);
      }
    },
    [],
  );

  const openPanel = useCallback(
    (chat: RoleplayChatSpec) => {
      log('[LP Mobile] textbook roleplay: panel opened', {
        task: ctx.task.id,
        chat: chat.id,
        resuming: Boolean(ctx.store.getValue(chat.blankId)),
        pro: isPro,
      });
      setOpenChat(chat);
    },
    [ctx, isPro],
  );

  return (
    <View className="gap-5">
      {/* The booking requirements: the student's own scene, recorded and never scored. */}
      <View className="gap-3">
        {stimulus.requirements.map((requirement, index) => (
          <RequirementField
            key={requirement.blankId}
            prompt={requirement.prompt}
            hint={requirement.hint}
            blankId={requirement.blankId}
            index={index}
          />
        ))}
      </View>

      {stimulus.instructions ? (
        <View className="gap-1">
          <TokenizedText text={stimulus.instructions} l2Code={l2Lang.code} />
          {instructions ? (
            <Text className="text-sm text-muted-foreground">{instructions}</Text>
          ) : null}
        </View>
      ) : null}

      {/* One button per chat: Start until a conversation exists, Resume afterwards. */}
      <View className="gap-3">
        {stimulus.chats.map((chat) => {
          const conversationId = (responses[chat.blankId] ?? '').trim();
          const label = emphasisRanges(chat.label);
          return (
            <View key={chat.id} className="gap-2 rounded-md border border-border p-3">
              <View className="flex-row items-center gap-2">
                <MessageCircle size={16} color={ICON_MUTED} />
                <View className="min-w-0 flex-1">
                  <TokenizedText
                    text={label.text}
                    formats={label.formats}
                    l2Code={l2Lang.code}
                  />
                </View>
              </View>
              <View className="flex-row gap-2">
                {/* Only a started conversation has language to review. */}
                {conversationId && (
                  <Pressable
                    onPress={() => void openFeedback(chat, conversationId)}
                    disabled={feedbackLoadingId === chat.id}
                    accessibilityRole="button"
                    accessibilityLabel={t('action.corrective_feedback')}
                    className={`flex-row items-center gap-1.5 rounded-md border border-border px-3 py-2 ${
                      feedbackLoadingId === chat.id ? 'opacity-50' : 'active:bg-muted'
                    }`}
                  >
                    {feedbackLoadingId === chat.id ? (
                      <ActivityIndicator size="small" color={ICON_MUTED} />
                    ) : (
                      <FilePenLine size={16} color={ICON_MUTED} />
                    )}
                    <Text className="text-sm text-foreground">
                      {t('action.corrective_feedback')}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => openPanel(chat)}
                  disabled={!conversationId && !ready}
                  accessibilityRole="button"
                  className={`flex-1 items-center rounded-md bg-primary px-4 py-2 ${
                    !conversationId && !ready ? 'opacity-50' : ''
                  }`}
                >
                  <Text className="text-sm font-medium text-primary-foreground">
                    {conversationId
                      ? t('action.resume_chat_number', { number: chat.id })
                      : t('action.start_chat_number', { number: chat.id })}
                  </Text>
                </Pressable>
              </View>
              {feedbackErrorId === chat.id && (
                <Text className="text-xs text-destructive">{t('msg.feedback_failed')}</Text>
              )}
            </View>
          );
        })}
      </View>

      {!ready ? (
        <Text className="text-xs text-muted-foreground">
          {t('msg.roleplay_fill_requirements')}
        </Text>
      ) : null}

      {stimulus.note ? (
        <View className="gap-1">
          <TokenizedText text={stimulus.note} l2Code={l2Lang.code} />
          {note ? <Text className="text-sm text-muted-foreground">{note}</Text> : null}
        </View>
      ) : null}

      {feedbackSource && (
        <CorrectiveFeedbackDialog
          open
          onOpenChange={(next) => {
            if (!next) setFeedbackSource(null);
          }}
          source={feedbackSource}
        />
      )}

      {openChat ? (
        <RoleplayChatPanel
          // A fresh panel per chat: each owns its own creation attempt and its own conversation.
          key={openChat.id}
          chat={openChat}
          stimulus={stimulus}
          proLoaded={loaded}
          isPro={isPro}
          onClose={() => setOpenChat(null)}
        />
      ) : null}
    </View>
  );
}

/** One requirement: the printed prompt, its hint, and the student's answer as a free blank. */
function RequirementField({
  prompt,
  hint,
  blankId,
  index,
}: {
  prompt: string;
  hint?: string;
  blankId: string;
  index: number;
}) {
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const field = useBlankDraft(blankId);
  const showTranslation = getL2(l2Lang.code).display.translation;

  const promptText = emphasisRanges(prompt);
  const promptTranslation = useInstructionTranslation(
    promptText.text,
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );
  const hintTranslation = useInstructionTranslation(
    hint ?? '',
    l1Lang.code,
    l2Lang.code,
    showTranslation && Boolean(hint),
  );

  return (
    <View className="gap-1">
      <View className="flex-row items-start gap-2">
        <Text className="mt-0.5 w-4 text-sm font-semibold text-primary">◆</Text>
        <View className="min-w-0 flex-1">
          <TokenizedText text={promptText.text} formats={promptText.formats} l2Code={l2Lang.code} />
          <Text className="text-muted-foreground">：</Text>
          {/* The workbook's hint is L2 too, so it is tokenized like the prompt above it. */}
          {hint ? (
            <View className="mt-0.5">
              <TokenizedText text={hint} l2Code={l2Lang.code} />
            </View>
          ) : null}
        </View>
      </View>
      {promptTranslation || hintTranslation ? (
        <Text className="pl-6 text-xs text-muted-foreground">
          {[promptTranslation, hintTranslation].filter(Boolean).join(' ')}
        </Text>
      ) : null}
      <TextInput
        value={field.value}
        onChangeText={field.onChange}
        onBlur={field.onBlur}
        accessibilityLabel={`${promptText.text} ${index + 1}`}
        className="ml-6 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
      />
    </View>
  );
}

/**
 * The conversation, in a full-screen panel over the task.
 *
 * Creation lives here rather than in the button so one code path owns "open the chat": a chat
 * with a stored id resumes, a chat without one is created and its id written into the `chat`
 * blank. That write is what makes the button read Resume afterwards, and it is made even if the
 * student closes the panel mid-request — the conversation exists on the server either way, so
 * dropping its id would orphan it.
 *
 * The Pro gate is rendered instead of creating anything: `POST /ai-chat/conversations` is one
 * of AI Chat's model-calling routes, so a free user cannot start a conversation at all.
 */
function RoleplayChatPanel({
  chat,
  stimulus,
  proLoaded,
  isPro,
  onClose,
}: {
  chat: RoleplayChatSpec;
  stimulus: RoleplayStimulus;
  proLoaded: boolean;
  isPro: boolean;
  onClose: () => void;
}) {
  const ctx = useTextbookTask()!;
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const insets = useSafeAreaInsets();

  const getConversationId = useCallback(
    () => (ctx.store.getValue(chat.blankId) ?? '').trim(),
    [ctx, chat.blankId],
  );
  const conversationId = useSyncExternalStore(
    ctx.store.subscribe,
    getConversationId,
    getConversationId,
  );

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const start = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    setError(null);
    const situation = roleplaySituation(stimulus, ctx.store.getResponses());
    log('[LP Mobile] textbook roleplay: creating conversation', {
      task: ctx.task.id,
      chat: chat.id,
      situationLength: situation.length,
      studentRole: chat.studentRole,
      aiRole: chat.aiRole,
    });
    try {
      const response = await createAiChatConversation({
        situation,
        studentRole: chat.studentRole,
        aiRole: chat.aiRole,
        l1Code: l1Lang.code,
        l2Code: l2Lang.code,
      });
      // Stored even if the panel was closed meanwhile: the conversation exists on the server,
      // and an id nobody kept is a conversation the student can never return to.
      ctx.store.setValue(chat.blankId, response.conversation.id);
      log('[LP Mobile] textbook roleplay: conversation created', {
        task: ctx.task.id,
        chat: chat.id,
        conversationId: response.conversation.id,
      });
    } catch (err) {
      const code = (err as { message?: string })?.message;
      log('[LP Mobile] textbook roleplay: create failed', {
        task: ctx.task.id,
        chat: chat.id,
        error: code ?? String(err),
      });
      setError(code === 'pro_required' ? 'pro_required' : 'failed');
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  }, [chat, ctx, l1Lang.code, l2Lang.code, stimulus]);

  // A chat with no stored id is created as soon as the panel opens — that is the "Start Chat"
  // action, and it is what lets the opener start streaming immediately.
  useEffect(() => {
    if (!proLoaded || !isPro || conversationId) return;
    void start();
    // The id is the only input: re-running on `start` would restart a conversation the moment
    // its id changed, which is the opposite of what is wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proLoaded, isPro, conversationId, chat.blankId]);

  const startOver = useCallback(() => {
    log('[LP Mobile] textbook roleplay: conversation gone, clearing the stored id', {
      task: ctx.task.id,
      chat: chat.id,
    });
    ctx.store.setValue(chat.blankId, '');
    setError(null);
  }, [chat.id, ctx]);

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
        <View className="flex-row items-center gap-3 border-b border-border px-3 py-2">
          <View className="min-w-0 flex-1">
            <TokenizedText text={chat.label} l2Code={l2Lang.code} />
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('action.close')}
            hitSlop={10}
            className="h-8 w-8 items-center justify-center rounded-md active:bg-muted"
          >
            <X size={18} color={ICON_MUTED} />
          </Pressable>
        </View>

        {!proLoaded ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : !isPro ? (
          <View className="flex-1 p-4">
            <ChatProGate />
          </View>
        ) : conversationId ? (
          // The conversation view is mounted with its provider: it caches what it loads into
          // the same mirror the history list reads, which is how a conversation started here
          // appears there without a second write path.
          <View className="flex-1">
            <AiChatProvider>
              <ChatConversationView
                conversationId={conversationId}
                embedded
                onStartOver={startOver}
              />
            </AiChatProvider>
          </View>
        ) : starting ? (
          <View className="flex-1 items-center justify-center gap-2">
            <ActivityIndicator />
            <Text className="text-sm text-muted-foreground">{t('msg.ai_chat_starting')}</Text>
          </View>
        ) : (
          <View className="flex-1 items-center justify-center gap-3 p-6">
            <Text className="text-center text-sm text-muted-foreground">
              {error === 'pro_required'
                ? t('msg.ai_chat_pro_title')
                : t('msg.ai_chat_start_failed')}
            </Text>
            {error === 'pro_required' ? (
              <ChatProGate />
            ) : (
              <Pressable onPress={() => void start()} className="flex-row items-center gap-1.5">
                <RotateCcw size={14} color={ICON_MUTED} />
                <Text className="text-sm font-medium text-primary">{t('action.retry')}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}
