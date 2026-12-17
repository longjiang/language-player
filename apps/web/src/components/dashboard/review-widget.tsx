'use client';

import Link from 'next/link';
import { useT } from '@/hooks/use-t';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetSignInState } from './widget-state';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const DOT_CLASSES: Record<'new' | 'learning' | 'review', string> = {
  new: 'bg-blue-500',
  learning: 'bg-red-500',
  review: 'bg-green-500',
};

/**
 * Review — the same due-today counts as the header button, with non-color
 * labels and numbers (SPEC-146 § Review). No carousel; the title and chevron
 * both open Review.
 */
export function ReviewWidget(props: { refreshToken?: number; profileLevel?: number }) {
  void props;
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { counts, totalDue, reviewHref, loaded } = useReviewCounts();
  const signedIn = status === 'authenticated' && !!session?.user;
  const signInHref = `/login?callbackUrl=${encodeURIComponent(pathname)}`;

  return (
    <DashboardWidgetShell
      id="review"
      title={t('title.review')}
      titleHref={reviewHref}
      bodyClassName="px-2 pb-1.5"
    >
      {status === 'loading' || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState onSignIn={() => router.push(signInHref)} compact />
      ) : totalDue === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1">
          <div className="grid grid-cols-3 gap-0.5 text-center">
            {([
              ['new', 0, 'dashboard.review_new'],
              ['learning', 0, 'dashboard.review_learning'],
              ['review', 0, 'dashboard.review_review'],
            ] as const).map(([dot, value, key]) => (
              <div key={dot} className="flex min-w-0 flex-col items-center gap-0.5">
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASSES[dot])} />
                <span className="max-w-full truncate text-[9px] leading-none text-muted-foreground">
                  {t(key)}
                </span>
                <span className="text-xs font-semibold leading-none tabular-nums">{value}</span>
              </div>
            ))}
          </div>
          <p className="text-center text-[11px] font-medium leading-tight">{t('dashboard.caught_up')}</p>
          <Link
            href={`/${l1.code}/${l2.code}/saved-words`}
            className={cn(buttonVariants({ size: 'xs', variant: 'outline' }), 'mx-auto min-h-7 h-auto px-2 py-1 text-[10px]')}
          >
            {t('action.add_saved_words')}
          </Link>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1">
          <div className="grid grid-cols-3 gap-0.5 text-center">
            {([
              ['new', counts.newCount, 'dashboard.review_new'],
              ['learning', counts.againCount, 'dashboard.review_learning'],
              ['review', counts.reviewCount, 'dashboard.review_review'],
            ] as const).map(([dot, value, key]) => (
              <div key={dot} className="flex min-w-0 flex-col items-center gap-0.5">
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASSES[dot])} />
                <span className="max-w-full truncate text-[9px] leading-none text-muted-foreground">
                  {t(key)}
                </span>
                <span className="text-xs font-semibold leading-none tabular-nums">{value}</span>
              </div>
            ))}
          </div>
          <p className="text-center text-[10px] font-medium leading-tight text-muted-foreground">
            {t('dashboard.review_total', { count: totalDue })}
          </p>
        </div>
      )}
    </DashboardWidgetShell>
  );
}
