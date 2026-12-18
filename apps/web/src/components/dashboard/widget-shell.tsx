'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { cn } from '@/lib/utils';
import type { DashboardWidgetId } from '@langplayer/shared';

interface DashboardWidgetShellProps {
  id: DashboardWidgetId;
  title: string;
  titleHref?: string;
  /** Study Tools has no header link or chevron (SPEC-146). */
  showChevron?: boolean;
  hideHeading?: boolean;
  icon?: LucideIcon;
  /** Optional level badge next to the title (Explore Media, Study Tools). */
  badge?: ReactNode;
  /** Put the badge directly after the title text instead of at the right edge. */
  badgeInline?: boolean;
  /** Smaller title/icon for the 1×1 variant (Playlists, Liked Videos, Review). */
  compact?: boolean;
  /** Extra header buttons (e.g. Live TV's mute toggle), placed before the chevron. */
  headerActions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * The card chrome shared by every dashboard widget: a fixed-footprint section
 * with a labelled heading, an optional title link and section chevron, and a
 * body that never scrolls vertically (SPEC-146 § Widget catalogue).
 */
export function DashboardWidgetShell({
  id,
  title,
  titleHref,
  showChevron = true,
  hideHeading = false,
  icon: Icon,
  badge,
  badgeInline = false,
  compact = false,
  headerActions,
  className,
  bodyClassName,
  children,
}: DashboardWidgetShellProps) {
  const t = useT();
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      data-dashboard-widget={id}
      className={cn(
        'group relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm',
        className,
      )}
    >
      {hideHeading ? (
        <h2 id={headingId} className="sr-only">
          {title}
        </h2>
      ) : (
        <div
          className={cn(
            'flex h-11 shrink-0 items-center',
            compact ? 'gap-1 ps-2 pe-0.5' : 'gap-1.5 ps-3 pe-0.5',
          )}
        >
          {Icon && (
            <Icon
              aria-hidden="true"
              className={cn(
                'shrink-0 text-primary',
                compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
              )}
            />
          )}
          {(() => {
            const heading = (
              <h2
                className={cn(
                  'min-w-0 truncate font-semibold text-foreground',
                  badgeInline ? 'shrink' : 'flex-1',
                  compact ? 'text-[11px]' : 'text-sm',
                )}
              >
                {titleHref ? (
                  <Link
                    href={titleHref}
                    className="rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {title}
                  </Link>
                ) : (
                  title
                )}
              </h2>
            );
            if (badgeInline) {
              return (
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  {heading}
                  {badge}
                </div>
              );
            }
            return (
              <>
                {heading}
                {badge}
              </>
            );
          })()}
          {headerActions}
          {showChevron && titleHref && (
            <Link
              href={titleHref}
              aria-label={t('dashboard.open_section', { title })}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight aria-hidden="true" className="h-2 w-2 rtl:rotate-180" />
            </Link>
          )}
        </div>
      )}
      <div className={cn('relative flex min-h-0 flex-1 flex-col', bodyClassName)}>
        {children}
      </div>
    </section>
  );
}
