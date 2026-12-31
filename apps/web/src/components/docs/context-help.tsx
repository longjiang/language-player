'use client';

import { CircleHelp } from 'lucide-react';
import { useLocale } from 'next-intl';
import type { HelpArticle } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { feedback, focusRing } from '@/components/ui/presentation';

/** Keep unsaved work, media state and open dialogs in the original tab. */
export function ContextHelp({ article }: { article?: HelpArticle }) {
  const locale = useLocale();
  const t = useT();
  if (!article) return null;
  const label = t('title.docs');
  return (
    <a href={`/docs/${article}?l1=${encodeURIComponent(locale)}`} target="_blank" rel="noopener noreferrer"
      title={label} aria-label={label}
      className={`grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground ${feedback} ${focusRing}`}>
      <CircleHelp aria-hidden className="size-5" />
    </a>
  );
}
