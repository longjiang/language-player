'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bookmark } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useReviewCounts } from '@/hooks/use-review-counts';

/** Current pair's Saved Words shortcut and shared due-card total (SPEC-066). */
export function SavedWordsButton() {
  const t = useT();
  const pathname = usePathname();
  const { l1, l2 } = useLanguage();
  const { totalDue, loaded } = useReviewCounts();
  const href = `/${l1.code}/${l2.code}/saved-words`;
  const active = pathname === href || pathname === `${href}/`;
  const label = loaded
    ? `${t('title.saved_words')} · ${t('dashboard.review_total', { count: totalDue })}`
    : t('title.saved_words');

  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? 'page' : undefined}
      data-testid="header-saved-words-button"
      className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-highlight/60 aria-[current=page]:text-highlight-foreground motion-safe:transition-colors focus-visible:outline-highlight-foreground"
    >
      <Bookmark className="h-5 w-5" aria-hidden="true" />
      {loaded && totalDue > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full border border-background bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground">
          {totalDue > 99 ? '99+' : totalDue}
        </span>
      )}
    </Link>
  );
}
