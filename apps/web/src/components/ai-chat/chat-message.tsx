'use client';

import type {
  AiChatAvatar,
  AiChatMessage,
  AiChatSegment,
} from '@langplayer/shared';
import { isAbsorbedAction } from '@langplayer/utils';
import { Footprints, Loader2 } from 'lucide-react';
import { snippetContext } from '@/lib/saved-source-navigation';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';
import { ChatAvatar } from '@/components/ai-chat/chat-avatar';

function Caret() {
  return (
    <span
      aria-hidden
      className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-primary align-baseline"
    />
  );
}

function NarrationSegment({
  segment,
  l2Code,
  l1Code,
  streaming,
}: {
  segment: AiChatSegment;
  l2Code: string;
  l1Code: string;
  streaming: boolean;
}) {
  const body = streaming ? (
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
      {segment.text}
      <Caret />
    </p>
  ) : (
    <TextActionMenu
      text={segment.text}
      l2Code={l2Code}
      l1Code={l1Code}
      alwaysShow
      hideSpeak
      translationBelow
      noMargin
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        <TokenizedText text={segment.text} l2Code={l2Code} context={snippetContext('generated','AI generated')} />
      </p>
    </TextActionMenu>
  );

  return (
    <div className="flex items-start gap-2 pl-1">
      <Footprints className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
      <div className="min-w-0 flex-1">{body}</div>
    </div>
  );
}

function DialogueSegment({
  segment,
  avatar,
  l2Code,
  l1Code,
  streaming,
}: {
  segment: AiChatSegment;
  avatar: AiChatAvatar | null;
  l2Code: string;
  l1Code: string;
  streaming: boolean;
}) {
  return (
    <div className="flex items-start gap-2">
      <ChatAvatar avatar={avatar} size={32} className="mt-0.5" />
      <div className="min-w-0 max-w-[75%]">
        {streaming ? (
          <div className="rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-2 text-sm leading-relaxed text-foreground">
            {segment.text}
            <Caret />
          </div>
        ) : (
          <TextActionMenu
            text={segment.text}
            l2Code={l2Code}
            l1Code={l1Code}
            alwaysShow
            translationBelow
            noMargin
          >
            <div className="rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-2 text-sm leading-relaxed text-foreground">
              <TokenizedText text={segment.text} l2Code={l2Code} context={snippetContext('generated','AI generated')} />
            </div>
          </TextActionMenu>
        )}
      </div>
    </div>
  );
}

/**
 * One transcript message. An assistant turn is a list of narration/dialogue
 * segments; a student action is hidden when the following narration absorbed
 * it, and rendered as narration only otherwise.
 */
export function ChatMessage({
  message,
  next,
  avatar,
  l1Code,
  l2Code,
  streaming = false,
}: {
  message: AiChatMessage;
  next?: AiChatMessage;
  avatar: AiChatAvatar | null;
  l1Code: string;
  l2Code: string;
  streaming?: boolean;
}) {
  if (message.role === 'user') {
    const isAction = isAbsorbedAction(message);
    if (!isAction) {
      return (
        <div className="flex justify-end">
          <div className="max-w-[75%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm leading-relaxed text-primary-foreground">
            {message.segments[0]?.text ?? ''}
          </div>
        </div>
      );
    }

    const absorbedByNext =
      next?.role === 'assistant' && next.segments[0]?.type === 'narration';
    if (absorbedByNext) return null;

    return (
      <div className="flex items-start gap-2 text-sm text-muted-foreground">
        <Footprints className="mt-1 h-3.5 w-3.5 shrink-0 opacity-70" />
        <p className="whitespace-pre-wrap">{message.segments[0]?.text ?? ''}</p>
      </div>
    );
  }

  if (message.segments.length === 0) {
    return (
      <div className="flex items-center gap-2 pl-1 text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span className="h-3 w-16 animate-pulse rounded bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {message.segments.map((segment, index) =>
        segment.type === 'narration' ? (
          <NarrationSegment
            key={index}
            segment={segment}
            l2Code={l2Code}
            l1Code={l1Code}
            streaming={streaming}
          />
        ) : (
          <DialogueSegment
            key={index}
            segment={segment}
            avatar={avatar}
            l2Code={l2Code}
            l1Code={l1Code}
            streaming={streaming}
          />
        ),
      )}
    </div>
  );
}
