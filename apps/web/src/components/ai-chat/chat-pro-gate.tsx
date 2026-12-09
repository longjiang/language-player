'use client';

import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useT } from '@/hooks/use-t';
import { ProBanner } from '@/components/pro-banner';
import { languageName } from '@/lib/language-data';

/**
 * Pro gate for every AI Chat page (the server enforces the same rule).
 *
 * The gate is the unified Pro banner's `gate` variant (SPEC-134 §1.6/§5.12):
 * lock icon, block explanation, the description of the gated feature, the
 * standard benefits sentence, the Upgrade CTA, the live sale, and — while
 * signed out — the log-in hint. A signed-out learner may already have Pro, so
 * the log-in prompt is the path rather than a separate sign-in card.
 */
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
    <ProBanner
      variant="gate"
      reason={t('msg.ai_chat_pro_banner')}
      detail={t('msg.ai_chat_pro_desc', { l2: languageName(l2.code, l1.code) })}
    />
  );
}
