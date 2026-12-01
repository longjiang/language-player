'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { cn } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';

export type AiChatMessageKind = 'say' | 'action';

/** Composer with the Say/Do toggle (SPEC-115). */
export function ChatComposer({
  onSend,
  disabled,
  l2Name,
  onFeedback,
  feedbackLoading = false,
  feedbackError = null,
}: {
  onSend: (text: string, kind: AiChatMessageKind) => void;
  disabled: boolean;
  l2Name: string;
  /** Optional: the host offers a report on the conversation (role-play task). */
  onFeedback?: () => void;
  feedbackLoading?: boolean;
  feedbackError?: string | null;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [kind, setKind] = useState<AiChatMessageKind>('say');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }, [text]);

  const submit = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value, kind);
    setText('');
    setKind('say');
  };

  return (
    <div className="shrink-0 border-t border-border bg-background p-3">
      <div className="mb-2 flex items-center gap-1.5" role="group" aria-label={t('label.type')}>
        {(['say', 'action'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
            className={cn(
              'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
              kind === value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {value === 'say' ? t('action.say') : t('action.do')}
          </button>
        ))}
        {onFeedback && (
          <button
            type="button"
            onClick={onFeedback}
            disabled={feedbackLoading}
            className="ml-auto rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            {feedbackLoading ? (
              <Loader2 className="inline h-3 w-3 animate-spin" aria-hidden />
            ) : (
              t('action.corrective_feedback')
            )}
          </button>
        )}
      </div>
      {feedbackError && <p className="mb-2 text-xs text-destructive">{feedbackError}</p>}
      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
          rows={1}
          disabled={disabled}
          placeholder={
            kind === 'action'
              ? t('placeholder.ai_chat_action')
              : t('placeholder.ai_chat_message', { l2: l2Name })
          }
          className="min-h-10 w-full resize-none rounded-2xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary disabled:opacity-60"
        />
        <button
          type="button"
          onClick={submit}
          disabled={disabled || !text.trim()}
          aria-label={t('action.send')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {disabled ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
