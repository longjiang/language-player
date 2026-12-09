'use client';

import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { usePromoDismissal } from '@/hooks/use-promo-dismissal';
import type { PromoScope } from '@langplayer/shared';
import { cn } from '@/lib/utils';

/**
 * A dismissible cross-surface promo (SPEC-133).
 *
 * Never a modal, never more than one per screen, and dismissal is synced per
 * account with a platform scope (§9.5). It renders nothing until the settings
 * blob has loaded, so a dismissed card cannot flash on load.
 */
export function PromoCard({
  promo,
  messageKey,
  actionLabelKey,
  href,
  icon: Icon,
  className,
}: {
  promo: { id: string; scope: PromoScope };
  messageKey: string;
  actionLabelKey: string;
  href: string;
  icon: LucideIcon;
  className?: string;
}) {
  const t = useT();
  const { dismissed, dismiss, ready } = usePromoDismissal(promo);
  if (!ready || dismissed) return null;

  return (
    <aside
      className={cn(
        'relative rounded-xl border border-border bg-card p-4 pr-10 text-sm',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-muted-foreground">{t(messageKey)}</p>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-block font-medium text-primary hover:underline"
          >
            {t(actionLabelKey)}
          </a>
        </div>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('promo.dont_show_again')}
        title={t('promo.dont_show_again')}
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
