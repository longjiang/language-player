'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { usePromoDismissal } from '@/hooks/use-promo-dismissal';
import type { PromoScope } from '@langplayer/shared';

/**
 * The promo banner shared by Explore (A6), the Web Reader (A7) and the EPUB
 * bookshelf (A4): one sentence whose linked phrase does something useful, an
 * optional leading slot (Explore's brand tiles), and a dismiss ×.
 *
 * The copy is one translated row with a tag around the linked phrase (e.g.
 * `<ext>Chrome browser extension</ext>` or `<app>mobile app</app>`), so a
 * translator can move that phrase within the sentence. Dismissal is per account
 * and `browser`-scoped (SPEC-133 §9.5); nothing renders until the settings blob
 * has loaded, so a dismissed banner cannot flash.
 */
export function PromoBanner({
  promo,
  messageKey,
  linkHref,
  linkTag = 'ext',
  leading,
}: {
  promo: { id: string; scope: PromoScope };
  messageKey: string;
  /** Where the linked phrase points. */
  linkHref: string;
  /** Tag name used in the translated sentence; defaults to `<ext>`. */
  linkTag?: string;
  leading?: ReactNode;
}) {
  const t = useT();
  const { dismissed, dismiss, ready } = usePromoDismissal(promo);
  if (!ready || dismissed) return null;

  return (
    <aside className="relative mb-6 flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 pr-10">
      {leading}

      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        {t.rich(messageKey, {
          [linkTag]: (chunks) => (
            <a
              href={linkHref}
              target={linkHref.startsWith('http') ? '_blank' : undefined}
              rel={linkHref.startsWith('http') ? 'noopener noreferrer' : undefined}
              className="font-medium text-primary hover:underline"
            >
              {chunks}
            </a>
          ),
        })}
      </p>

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
