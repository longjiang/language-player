'use client';

import Link from 'next/link';
import { Loader2, Lock } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useT } from '@/hooks/use-t';
import { buttonVariants } from '@/components/ui/button';

/** Pro gate for every AI Chat surface (the server enforces the same rule). */
export function ChatProGate() {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { isPro, loaded } = useSubscriptionContext();

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (isPro) return null;

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-border bg-card p-6 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <Lock className="h-5 w-5 text-muted-foreground" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-foreground">
          {t('msg.ai_chat_pro_title')}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('msg.ai_chat_pro_desc', { l2: l2.name })}
        </p>
        <Link
          href={`/${l1.code}/${l2.code}/go-pro`}
          className={buttonVariants({ size: 'sm', className: 'mt-5' })}
        >
          {t('action.go_pro')}
        </Link>
      </div>
    </div>
  );
}
