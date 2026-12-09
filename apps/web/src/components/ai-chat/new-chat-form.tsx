'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpDown, Loader2, Sparkles, X } from 'lucide-react';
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
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { languageName } from '@/lib/language-data';
import { clearAiChatDraft, readAiChatDraft } from '@/lib/ai-chat-storage';
import { buttonVariants } from '@/components/ui/button';
import { ProBanner } from '@/components/pro-banner';
import { log } from '@/lib/logger';

const fieldClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary';

/** New chat: situation, both roles, then start (SPEC-115). */
export function NewChatForm() {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const router = useRouter();
  const l2Label = languageName(l2.code, l1.code);

  const [situation, setSituation] = useState('');
  const [studentRole, setStudentRole] = useState('');
  const [aiRole, setAiRole] = useState('');
  const [autoFilling, setAutoFilling] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** True after the server refused the action because AI Chat is Pro-only. */
  const [proRequired, setProRequired] = useState(false);

  const situationLength = situation.trim().length;
  const remaining = MAX_SITUATION_CHARS - situation.length;
  const canAutoFill =
    situationLength >= MIN_AUTOFILL_SITUATION_CHARS &&
    remaining >= AUTOFILL_SITUATION_RESERVE &&
    !autoFilling &&
    !starting;
  const canStart =
    situationLength >= MIN_SITUATION_CHARS &&
    situation.length <= MAX_SITUATION_CHARS &&
    studentRole.trim().length >= 1 &&
    studentRole.trim().length <= MAX_ROLE_CHARS &&
    aiRole.trim().length >= 1 &&
    aiRole.trim().length <= MAX_ROLE_CHARS &&
    !starting;

  useEffect(() => {
    const draft = readAiChatDraft(l1.code, l2.code);
    if (!draft) return;
    setSituation(draft.situation);
    setStudentRole(draft.studentRole);
    setAiRole(draft.aiRole);
    clearAiChatDraft();
    log('[LP Web] ai chat draft applied', { situationChars: draft.situation.length });
  }, [l1.code, l2.code]);

  const counterClass = useMemo(
    () =>
      situation.length > MAX_SITUATION_CHARS * 0.8
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-muted-foreground',
    [situation.length],
  );

  const autoFill = async () => {
    if (!canAutoFill) return;
    setAutoFilling(true);
    setError(null);
    setProRequired(false);
    try {
      const response = await getAiChatSituationDetails({
        situation,
        l1Code: l1.code,
        l2Code: l2.code,
      });
      setSituation((current) => appendSituationDetails(current, response.details));
      if (response.studentRole) {
        setStudentRole((current) => (current.trim() ? current : response.studentRole!));
      }
      if (response.aiRole) {
        setAiRole((current) => (current.trim() ? current : response.aiRole!));
      }
      log('[LP Web] ai chat situation details added', {
        added: response.details.length,
        studentRole: Boolean(response.studentRole),
        aiRole: Boolean(response.aiRole),
      });
    } catch (err) {
      const code = (err as { message?: string })?.message;
      setError(
        code === 'situation_full'
          ? t('msg.ai_chat_situation_full')
          : t('msg.ai_chat_auto_fill_failed'),
      );
      log('[LP Web] ai chat situation details failed', {
        error: code ?? String(err),
      });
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
    setProRequired(false);
    try {
      const response = await createAiChatConversation({
        situation: situation.trim(),
        studentRole: studentRole.trim(),
        aiRole: aiRole.trim(),
        l1Code: l1.code,
        l2Code: l2.code,
      });
      log('[LP Web] ai chat conversation created', {
        id: response.conversation.id,
      });
      router.replace(`/${l1.code}/${l2.code}/ai-chat/${response.conversation.id}`);
    } catch (err) {
      const code = (err as { message?: string })?.message;
      if (code === 'pro_required') {
        setProRequired(true);
      } else {
        setError(t('msg.ai_chat_start_failed'));
      }
      log('[LP Web] ai chat create failed', { error: code ?? String(err) });
      setStarting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-center gap-2 border-b border-border p-3">
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
          {t('action.new_chat')}
        </h1>
        <Link
          href={`/${l1.code}/${l2.code}/ai-chat`}
          aria-label={t('action.close')}
          className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </Link>
      </div>

      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 p-4">
        <div>
          <label
            htmlFor="ai-chat-situation"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {t('label.situation')}
          </label>
          <textarea
            id="ai-chat-situation"
            value={situation}
            onChange={(event) => setSituation(event.target.value)}
            rows={4}
            maxLength={MAX_SITUATION_CHARS}
            placeholder={t('placeholder.ai_chat_situation')}
            className={`${fieldClass} resize-y`}
          />
          <button
            type="button"
            onClick={() => void autoFill()}
            disabled={!canAutoFill}
            className="mt-2 inline-flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
          >
            {autoFilling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {autoFilling
              ? t('msg.ai_chat_auto_fill_adding')
              : t('action.auto_fill_more_details')}
          </button>
          <div className="mt-1 flex items-start justify-between gap-3 text-xs">
            <span className="text-muted-foreground">
              {t('msg.ai_chat_auto_fill_hint')}
            </span>
            <span className={`shrink-0 tabular-nums ${counterClass}`}>
              {situation.length}/{MAX_SITUATION_CHARS}
            </span>
          </div>
        </div>

        <div>
          <label
            htmlFor="ai-chat-student-role"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {t('label.you_play')}
          </label>
          <input
            id="ai-chat-student-role"
            value={studentRole}
            onChange={(event) => setStudentRole(event.target.value)}
            maxLength={MAX_ROLE_CHARS}
            placeholder={t('placeholder.ai_chat_you_play')}
            className={fieldClass}
          />
        </div>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={swapRoles}
            aria-label={t('action.swap_roles')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            {t('action.swap_roles')}
          </button>
        </div>

        <div>
          <label
            htmlFor="ai-chat-ai-role"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {t('label.ai_plays')}
          </label>
          <input
            id="ai-chat-ai-role"
            value={aiRole}
            onChange={(event) => setAiRole(event.target.value)}
            maxLength={MAX_ROLE_CHARS}
            placeholder={t('placeholder.ai_chat_ai_plays')}
            className={fieldClass}
          />
        </div>

        <p className="text-sm text-muted-foreground">
          {t('msg.ai_chat_form_hint', { l2: l2Label })}
        </p>

        {proRequired ? (
          <ProBanner reason={t('msg.ai_chat_pro_banner')} />
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void start()}
            disabled={!canStart}
            className={`${buttonVariants({ size: 'default' })} ${canStart ? '' : 'opacity-50'}`}
          >
            {starting && <Loader2 className="h-4 w-4 animate-spin" />}
            {starting ? t('msg.ai_chat_starting') : t('action.start_chat')}
          </button>
        </div>
      </div>
    </div>
  );
}
