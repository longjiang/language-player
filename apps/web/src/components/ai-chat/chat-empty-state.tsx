'use client';

import Link from 'next/link';
import { MessageCircle, Plus } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { buttonVariants } from '@/components/ui/button';

/** Desktop right-pane empty state when no conversation is selected. */
export function ChatEmptyState() {
  const t = useT();
  const { l1, l2 } = useLanguage();

  return (
    <div className="hidden flex-1 flex-col items-center justify-center gap-3 p-8 text-center lg:flex">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
        <MessageCircle className="h-7 w-7 text-muted-foreground" />
      </span>
      <p className="text-sm text-muted-foreground">{t('msg.ai_chat_empty_hint')}</p>
      <Link
        href={`/${l1.code}/${l2.code}/ai-chat/new`}
        className={buttonVariants({ size: 'sm', className: 'mt-1' })}
      >
        <Plus className="h-4 w-4" />
        {t('action.new_chat')}
      </Link>
    </div>
  );
}
