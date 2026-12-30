'use client';

import Link from 'next/link';
import { RotateCcw } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetSignInState } from './widget-state';
import { cn } from '@/lib/utils';
import type { DashboardWidgetProps } from './widget-types';

const NUMBER_CLASSES: Record<'new' | 'learning' | 'review', string> = {
  new: 'text-level5-text',
  learning: 'text-level4-text',
  review: 'text-level7-text',
};

/** Review shows the due total or caught-up message and a three-way breakdown. */
export function ReviewWidget({ size }: DashboardWidgetProps) {
  const t = useT();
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
          className="absolute inset-0 z-10 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-highlight-foreground"
        />
      )}
      {status === 'loading' || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState onSignIn={() => router.push(signInHref)} compact />
      ) : totalDue === 0 ? (
        <ReviewCaughtUp wide={wide} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
          <p
            className={cn(
              'text-center font-bold leading-tight text-foreground',
              wide ? 'text-2xl' : 'text-lg',
            )}
          >
            {t('dashboard.review_total', { count: totalDue })}
          </p>
          <ReviewNumbers counts={counts} wide={wide} />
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
    <div className="grid grid-cols-[1fr_1fr_1.3fr] gap-1 text-center">
      {([
        ['new', counts.newCount, 'dashboard.review_new'],
        ['learning', counts.againCount, 'dashboard.review_learning'],
        ['review', counts.reviewCount, 'dashboard.review_review'],
      ] as const).map(([tone, value, key]) => (
        <div key={tone} className="flex min-w-0 flex-col items-center">
          <span
            className={cn(
              'font-bold leading-none tabular-nums',
              wide ? 'text-xl' : 'text-sm',
              NUMBER_CLASSES[tone],
            )}
          >
            {value}
          </span>
          <span
            className={cn(
              'mt-1 max-w-full line-clamp-2 break-words text-muted-foreground',
              wide ? 'text-xs' : 'text-[10px] leading-tight',
            )}
          >
            {t(key)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ReviewCaughtUp({ wide }: { wide: boolean }) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
      <ReviewNumbers counts={{ newCount: 0, againCount: 0, reviewCount: 0 }} wide={wide} />
      <p className={cn('text-center font-medium leading-tight', wide ? 'text-sm' : 'text-[11px]')}>
        {t('dashboard.caught_up')}
      </p>
    </div>
  );
}
