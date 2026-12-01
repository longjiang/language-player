'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FilePenLine, Loader2, MessageCircle, RotateCcw, X } from 'lucide-react';
import {
  emphasisRanges,
  roleplayRequirementsReady,
  roleplaySituation,
  type RoleplayChatSpec,
  type RoleplayStimulus,
} from '@langplayer/textbooks';
import { createAiChatConversation, getAiChatConversation } from '@langplayer/api-client';
import { chatTurnsFromMessages, type CorrectiveFeedbackSource } from '@langplayer/utils';
import { TokenizedText } from '@/components/tokenized-text';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { AiChatProvider } from '@/components/ai-chat/ai-chat-provider';
import { ChatConversation } from '@/components/ai-chat/chat-conversation';
import { ChatProGate } from '@/components/ai-chat/chat-pro-gate';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { log, logerr } from '@/lib/logger';
import { useTextbookTask } from './task-provider';
import { useBlankDraft } from './use-blank-draft';
import { useInstructionTranslation } from './use-instruction-translation';
import { CorrectiveFeedbackDialog } from '@/components/reader/corrective-feedback-dialog';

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
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();
  const { isPro, loaded } = useSubscriptionContext();
  const showTranslation = getL2(l2.code).display.translation;

  const getResponses = useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]);
  const responses = useSyncExternalStore(ctx.store.subscribe, getResponses, getResponses);
  const ready = roleplayRequirementsReady(stimulus, responses);

  const instructions = useInstructionTranslation(
    stimulus.instructions ?? '',
    l1.code,
    l2.code,
    showTranslation && Boolean(stimulus.instructions),
  );
  const note = useInstructionTranslation(
    stimulus.note ?? '',
    l1.code,
    l2.code,
    showTranslation && Boolean(stimulus.note),
  );

  /** The chat whose panel is open, by spec id. */
  const [openChat, setOpenChat] = useState<RoleplayChatSpec | null>(null);
  /** The report being shown (null = closed), and the chat it is loading for. */
  const [feedbackSource, setFeedbackSource] = useState<CorrectiveFeedbackSource | null>(null);
  const [feedbackLoadingId, setFeedbackLoadingId] = useState<string | null>(null);
  const [feedbackErrorId, setFeedbackErrorId] = useState<string | null>(null);

  /**
   * Load the conversation and report on it.
   *
   * The full transcript is fetched because the learner's turns are answers to
   * the AI's questions; the report only corrects the learner's own turns, which
   * the shared chat prompt enforces (SPEC-122 § Tasks).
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
          `[LP Web] roleplay feedback: could not load conversation ${conversationId}: ${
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
      log('[LP Web] textbook roleplay: panel opened', {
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
    <section className="flex flex-col gap-5">
      {/* The booking requirements: the student's own scene, recorded and never scored. */}
      <div className="flex flex-col gap-3">
        {stimulus.requirements.map((requirement, index) => (
          <RequirementField
            key={requirement.blankId}
            prompt={requirement.prompt}
            hint={requirement.hint}
            blankId={requirement.blankId}
            index={index}
          />
        ))}
      </div>

      {stimulus.instructions ? (
        <div className="flex flex-col gap-1">
          <div className="text-foreground">
            <TokenizedText text={stimulus.instructions} l2Code={l2.code} />
          </div>
          {instructions ? (
            <p className="text-sm text-muted-foreground">{instructions}</p>
          ) : null}
        </div>
      ) : null}

      {/* One button per chat: Start until a conversation exists, Resume afterwards. */}
      <div className="flex flex-col gap-3">
        {stimulus.chats.map((chat) => {
          const conversationId = (responses[chat.blankId] ?? '').trim();
          const label = emphasisRanges(chat.label);
          return (
            <div key={chat.id} className="flex flex-col gap-1">
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  <MessageCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0 text-foreground">
                    <TokenizedText text={label.text} formats={label.formats} l2Code={l2.code} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {/* Only a started conversation has language to review. */}
                  {conversationId && (
                    <button
                      type="button"
                      onClick={() => void openFeedback(chat, conversationId)}
                      disabled={feedbackLoadingId === chat.id}
                      className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      {feedbackLoadingId === chat.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <FilePenLine className="h-4 w-4" aria-hidden />
                      )}
                      {t('action.corrective_feedback')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openPanel(chat)}
                    disabled={!conversationId && !ready}
                    className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {conversationId
                      ? t('action.resume_chat_number', { number: chat.id })
                      : t('action.start_chat_number', { number: chat.id })}
                  </button>
                </div>
              </div>
              {feedbackErrorId === chat.id && (
                <p className="px-1 text-xs text-destructive">{t('msg.feedback_failed')}</p>
              )}
            </div>
          );
        })}
      </div>

      {!ready ? (
        <p className="text-xs text-muted-foreground">{t('msg.roleplay_fill_requirements')}</p>
      ) : null}

      {stimulus.note ? (
        <div className="flex flex-col gap-1">
          <div className="text-foreground">
            <TokenizedText text={stimulus.note} l2Code={l2.code} />
          </div>
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
        </div>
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
    </section>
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
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const field = useBlankDraft(blankId);
  const showTranslation = getL2(l2.code).display.translation;

  const promptText = emphasisRanges(prompt);
  const promptTranslation = useInstructionTranslation(promptText.text, l1.code, l2.code, showTranslation);
  const hintTranslation = useInstructionTranslation(
    hint ?? '',
    l1.code,
    l2.code,
    showTranslation && Boolean(hint),
  );

  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-start gap-2 text-foreground">
        <span className="mt-0.5 w-4 shrink-0 text-sm font-semibold text-primary" aria-hidden>
          ◆
        </span>
        <span className="min-w-0 flex-1">
          <TokenizedText text={promptText.text} formats={promptText.formats} l2Code={l2.code} />
          <span className="text-muted-foreground">：</span>
          {/* The workbook's hint is L2 too, so it is tokenized like the prompt above it. */}
          {hint ? <span className="ml-1 text-muted-foreground">
            <TokenizedText text={hint} l2Code={l2.code} />
          </span> : null}
        </span>
      </span>
      {(promptTranslation || hintTranslation) && (
        <span className="pl-6 text-xs text-muted-foreground">
          {[promptTranslation, hintTranslation].filter(Boolean).join(' ')}
        </span>
      )}
      <input
        type="text"
        value={field.value}
        onChange={(event) => field.onChange(event.target.value)}
        onCompositionStart={field.onCompositionStart}
        onCompositionEnd={(event) => field.onCompositionEnd(event.currentTarget.value)}
        onBlur={field.onBlur}
        aria-label={`${promptText.text} ${index + 1}`}
        className="ml-6 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      />
    </label>
  );
}

/**
 * The conversation, in a panel over the task.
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
  const { l1, l2 } = useLanguage();
  const t = useT();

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
    log('[LP Web] textbook roleplay: creating conversation', {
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
        l1Code: l1.code,
        l2Code: l2.code,
      });
      // Stored even if the panel was closed meanwhile: the conversation exists on the server,
      // and an id nobody kept is a conversation the student can never return to.
      ctx.store.setValue(chat.blankId, response.conversation.id);
      log('[LP Web] textbook roleplay: conversation created', {
        task: ctx.task.id,
        chat: chat.id,
        conversationId: response.conversation.id,
      });
    } catch (err) {
      const code = (err as { message?: string })?.message;
      log('[LP Web] textbook roleplay: create failed', {
        task: ctx.task.id,
        chat: chat.id,
        error: code ?? String(err),
      });
      setError(code === 'pro_required' ? 'pro_required' : 'failed');
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  }, [chat, ctx, l1.code, l2.code, stimulus]);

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
    log('[LP Web] textbook roleplay: conversation gone, clearing the stored id', {
      task: ctx.task.id,
      chat: chat.id,
    });
    ctx.store.setValue(chat.blankId, '');
    setError(null);
  }, [chat.id, ctx]);

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[90vh] w-[min(56rem,95vw)] max-w-none flex-col gap-0 overflow-hidden p-0"
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-border p-3">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-sm font-normal text-foreground">
              <TokenizedText text={chat.label} l2Code={l2.code} />
            </DialogTitle>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('action.close')}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!proLoaded ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !isPro ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <ChatProGate />
          </div>
        ) : conversationId ? (
          // The conversation view is mounted with its provider: it caches what it loads into
          // the same mirror the history list reads, which is how a conversation started here
          // appears there without a second write path.
          <div className="min-h-0 flex-1">
            <AiChatProvider>
              <ChatConversation
                conversationId={conversationId}
                embedded
                onStartOver={startOver}
              />
            </AiChatProvider>
          </div>
        ) : starting ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t('msg.ai_chat_starting')}</p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {error === 'pro_required'
                ? t('msg.ai_chat_pro_title')
                : t('msg.ai_chat_start_failed')}
            </p>
            {error === 'pro_required' ? (
              <ChatProGate />
            ) : (
              <button
                type="button"
                onClick={() => void start()}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('action.retry')}
              </button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
