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
    <aside className="relative mb-4 flex items-center gap-3 rounded-xl border border-highlight-foreground/20 bg-highlight/20 px-3 py-2.5 pr-11 sm:px-4 sm:pr-11">
      {leading}

      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        {t.rich(messageKey, {
          [linkTag]: (chunks) => (
            <a
              href={linkHref}
              target={linkHref.startsWith('http') ? '_blank' : undefined}
              rel={linkHref.startsWith('http') ? 'noopener noreferrer' : undefined}
              className="font-semibold text-highlight-foreground underline decoration-highlight-foreground/40 underline-offset-2 hover:decoration-current focus-visible:outline-highlight-foreground"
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
        className="absolute right-1 top-1 grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-highlight-foreground motion-safe:transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
