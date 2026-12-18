'use client';

import Link from 'next/link';
import { RotateCcw } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetSignInState } from './widget-state';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { DashboardWidgetProps } from './widget-types';

const NUMBER_CLASSES: Record<'new' | 'learning' | 'review', string> = {
  new: 'text-blue-500',
  learning: 'text-red-500',
  review: 'text-green-500',
};

/**
 * Review — big color-coded due numbers with labels underneath, then the total
 * due after a clear gap. The 2×1 variant enlarges the typography (SPEC-146
 * follow-up). No carousel; the title and chevron both open Review.
 */
export function ReviewWidget({ size }: DashboardWidgetProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { counts, totalDue, reviewHref, loaded } = useReviewCounts();
  const signedIn = status === 'authenticated' && !!session?.user;
  const signInHref = `/login?callbackUrl=${encodeURIComponent(pathname)}`;
  const wide = size?.cols === 2;
  const bodyTapTarget = signedIn && loaded;

  return (
    <DashboardWidgetShell
      id="review"
      title={t('title.review')}
      titleHref={reviewHref}
      icon={RotateCcw}
      compact={!wide}
      bodyClassName={wide ? 'px-3 pb-2' : 'px-2 pb-1.5'}
    >
      {bodyTapTarget && (
        <Link
          href={reviewHref}
          aria-label={t('dashboard.open_section', { title: t('title.review') })}
          className="absolute inset-0 z-10 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      )}
      {status === 'loading' || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState onSignIn={() => router.push(signInHref)} compact />
      ) : totalDue === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
          <ReviewNumbers counts={{ newCount: 0, againCount: 0, reviewCount: 0 }} wide={wide} />
          <p className={cn('text-center font-medium leading-tight', wide ? 'text-sm' : 'text-[11px]')}>
            {t('dashboard.caught_up')}
          </p>
          <Link
            href={`/${l1.code}/${l2.code}/saved-words`}
            className={cn(
              buttonVariants({ size: 'xs', variant: 'outline' }),
              'relative z-20 mx-auto min-h-7 h-auto px-2 py-1 text-[10px]',
            )}
          >
            {t('action.add_saved_words')}
          </Link>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
          <ReviewNumbers counts={counts} wide={wide} />
          <p
            className={cn(
              'mt-1 text-center font-medium leading-tight text-muted-foreground',
              wide ? 'text-sm' : 'text-[10px]',
            )}
          >
            {t('dashboard.review_total', { count: totalDue })}
          </p>
        </div>
      )}
    </DashboardWidgetShell>
  );
}

function ReviewNumbers({
  counts,
  wide,
}: {
  counts: { newCount: number; againCount: number; reviewCount: number };
  wide: boolean;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-3 gap-1 text-center">
      {([
        ['new', counts.newCount, 'dashboard.review_new'],
        ['learning', counts.againCount, 'dashboard.review_learning'],
        ['review', counts.reviewCount, 'dashboard.review_review'],
      ] as const).map(([tone, value, key]) => (
        <div key={tone} className="flex min-w-0 flex-col items-center">
          <span
            className={cn(
              'font-bold leading-none tabular-nums',
              wide ? 'text-4xl' : 'text-xl',
              NUMBER_CLASSES[tone],
            )}
          >
            {value}
          </span>
          <span
            className={cn(
              'mt-1 max-w-full truncate text-muted-foreground',
              wide ? 'text-xs' : 'text-[9px] leading-none',
            )}
          >
            {t(key)}
          </span>
        </div>
      ))}
    </div>
  );
}
