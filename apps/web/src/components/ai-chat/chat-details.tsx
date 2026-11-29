'use client';

import type { AiChatConversation } from '@langplayer/shared';
import { fallbackConversationTitle } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { languageName } from '@/lib/language-data';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChatAvatar } from '@/components/ai-chat/chat-avatar';

/**
 * Full scene details for the conversation header (SPEC-115).
 *
 * The header truncates the title and subtitle; this dialog keeps the complete
 * situation and both roles reachable at any point in the conversation.
 */
export function ChatDetailsDialog({
  conversation,
  open,
  onOpenChange,
}: {
  conversation: AiChatConversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { l1 } = useLanguage();
  const title =
    conversation.title ||
    fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const languagePair = `${languageName(conversation.l1Code, l1.code)} → ${languageName(
    conversation.l2Code,
    l1.code,
  )}`;
  const created = new Date(conversation.createdAt).toLocaleDateString(l1.code, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const rows = [
    { label: t('label.situation'), value: conversation.situation, pre: true },
    { label: t('label.you_play'), value: conversation.studentRole, pre: false },
    { label: t('label.ai_plays'), value: conversation.aiRole, pre: false },
    { label: t('label.language'), value: languagePair, pre: false },
    { label: t('label.created'), value: created, pre: false },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="flex-row items-center gap-3 pr-8">
          <ChatAvatar avatar={conversation.avatar} size={48} />
          <div className="min-w-0">
            <DialogTitle className="truncate text-base font-semibold">{title}</DialogTitle>
            <p className="mt-1 text-xs text-muted-foreground">{languagePair}</p>
          </div>
        </DialogHeader>
        <dl className="mt-2 space-y-3 text-sm">
          {rows.map((row) => (
            <div key={row.label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {row.label}
              </dt>
              <dd
                className={
                  row.pre
                    ? 'mt-1 whitespace-pre-wrap text-foreground'
                    : 'mt-1 text-foreground'
                }
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
