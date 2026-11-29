'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Loader2,
  MessageSquarePlus,
  MoreVertical,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { AiChatMirrorConversation } from '@langplayer/shared';
import { cn, conversationSubtitle, fallbackConversationTitle } from '@langplayer/utils';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChatAvatar } from '@/components/ai-chat/chat-avatar';
import { useAiChatContext } from '@/components/ai-chat/ai-chat-provider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { writeAiChatDraft } from '@/lib/ai-chat-storage';
import { log } from '@/lib/logger';

function relativeLabel(timestamp: number, locale: string): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(diff / 60000);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, {
      numeric: 'auto',
      style: 'narrow',
    });
    if (minutes < 1) return rtf.format(0, 'second');
    if (minutes < 60) return rtf.format(-minutes, 'minute');
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return rtf.format(-hours, 'hour');
    const days = Math.floor(hours / 24);
    if (days < 7) return rtf.format(-days, 'day');
  } catch {
    /* fall through to a date */
  }
  return new Date(timestamp).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
  });
}

function HistoryRow({
  conversation,
  active,
  locale,
  onDelete,
  onDuplicate,
}: {
  conversation: AiChatMirrorConversation;
  active: boolean;
  locale: string;
  onDelete: (conversation: AiChatMirrorConversation) => void;
  onDuplicate: (conversation: AiChatMirrorConversation) => void;
}) {
  const t = useT();
  const title =
    conversation.title || fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const subtitle = conversationSubtitle(conversation);

  return (
    <div className="group relative flex items-start">
      <Link
        href={`/${conversation.l1Code}/${conversation.l2Code}/ai-chat/${conversation.id}`}
        className={cn(
          'flex min-w-0 flex-1 items-start gap-2.5 rounded-lg py-2 pl-2 pr-8 transition-colors hover:bg-muted',
          active && 'bg-muted',
        )}
      >
        <ChatAvatar avatar={conversation.avatar} size={36} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-sm font-medium text-foreground">{title}</span>
            <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
              {relativeLabel(conversation.updatedAt, locale)}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        </span>
      </Link>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t('action.more')}
            className="absolute right-1 top-1.5 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-80 transition-colors hover:bg-background hover:text-foreground focus-visible:opacity-100"
            onClick={(event) => event.stopPropagation()}
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-1">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
            onClick={() => onDuplicate(conversation)}
          >
            <MessageSquarePlus className="h-4 w-4" />
            {t('action.new_chat_same_details')}
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-destructive hover:bg-muted"
            onClick={() => onDelete(conversation)}
          >
            <Trash2 className="h-4 w-4" />
            {t('action.delete_conversation')}
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * The conversation list. On desktop it lives in the layout's left pane; on
 * small screens the page renders the same component full width.
 */
export function ChatHistoryPane() {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const { conversations, loading, error, refresh, remove } = useAiChatContext();
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<AiChatMirrorConversation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  const activeId = useMemo(() => {
    const prefix = `/${l1.code}/${l2.code}/ai-chat/`;
    if (!pathname.startsWith(prefix)) return null;
    const rest = pathname.slice(prefix.length).split('/')[0];
    return rest && rest !== 'new' ? rest : null;
  }, [pathname, l1.code, l2.code]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conversation) => {
      const haystack = [
        conversation.title ?? '',
        conversation.aiRole,
        conversation.studentRole,
        conversation.situation,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [conversations, query]);

  const startFromConversation = (conversation: AiChatMirrorConversation) => {
    // The list is scoped by L2 only, so a row can come from another UI
    // language. The draft belongs to the pair the new-chat form will open.
    writeAiChatDraft({
      l1Code: l1.code,
      l2Code: l2.code,
      situation: conversation.situation,
      studentRole: conversation.studentRole,
      aiRole: conversation.aiRole,
    });
    log('[LP Web] ai chat new draft from conversation', { id: conversation.id });
    router.push(`/${l1.code}/${l2.code}/ai-chat/new`);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(false);
    try {
      const wasActive = activeId === pendingDelete.id;
      await remove(pendingDelete.id);
      log('[LP Web] ai chat deleted', { id: pendingDelete.id });
      setPendingDelete(null);
      if (wasActive) router.replace(`/${l1.code}/${l2.code}/ai-chat`);
    } catch (err) {
      log('[LP Web] ai chat delete failed', {
        id: pendingDelete.id,
        error: (err as Error)?.message ?? String(err),
      });
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border p-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label={t('action.back')}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
          {t('title.ai_chat')}
        </h1>
        <Link
          href={`/${l1.code}/${l2.code}/ai-chat/new`}
          className={buttonVariants({ size: 'xs', className: 'shrink-0' })}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('action.new_chat')}
        </Link>
      </div>

      <div className="p-3 pb-1">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('msg.search_conversations')}
            className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading && conversations.length === 0 && (
          <div className="space-y-2 p-1">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex animate-pulse items-center gap-2.5 py-2">
                <span className="h-9 w-9 shrink-0 rounded-full bg-muted" />
                <span className="flex-1 space-y-1.5">
                  <span className="block h-3 w-2/3 rounded bg-muted" />
                  <span className="block h-2.5 w-1/2 rounded bg-muted" />
                </span>
              </div>
            ))}
          </div>
        )}

        {error && conversations.length === 0 && !loading && (
          <div className="p-4 text-center text-sm text-muted-foreground">
            <p>{t('msg.ai_chat_load_failed')}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-2 text-sm font-medium text-primary hover:underline"
            >
              {t('action.retry')}
            </button>
          </div>
        )}

        {!loading && !error && conversations.length === 0 && (
          <div className="p-4 text-center text-sm text-muted-foreground">
            <p className="font-medium text-foreground">{t('msg.ai_chat_empty')}</p>
            <p className="mt-1">{t('msg.ai_chat_empty_hint')}</p>
          </div>
        )}

        {conversations.length > 0 && filtered.length === 0 && (
          <p className="p-4 text-center text-sm text-muted-foreground">
            {t('msg.ai_chat_no_results')}
          </p>
        )}

        {filtered.map((conversation) => (
          <HistoryRow
            key={conversation.id}
            conversation={conversation}
            active={activeId === conversation.id}
            locale={l1.code}
            onDelete={(item) => {
              setDeleteError(false);
              setPendingDelete(item);
            }}
            onDuplicate={startFromConversation}
          />
        ))}
      </div>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('action.delete_conversation')}</DialogTitle>
            <DialogDescription>
              {t('msg.delete_conversation_confirm')}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p className="text-sm text-destructive">{t('msg.ai_chat_delete_failed')}</p>
          )}
          <DialogFooter>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setPendingDelete(null)}
              className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50"
            >
              {t('action.cancel')}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
              className="flex items-center gap-2 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
            >
              {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('action.delete')}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
