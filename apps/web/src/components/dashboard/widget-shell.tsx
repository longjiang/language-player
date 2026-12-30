'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { interactivePanel } from '@/components/ui/presentation';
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
        interactivePanel,
        'group relative flex h-full min-h-0 flex-col overflow-hidden',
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
            'flex shrink-0 items-center pe-0',
            compact ? 'h-8' : 'h-9',
            compact ? 'gap-1 ps-2' : 'gap-1.5 ps-3',
          )}
        >
          {Icon && (
            <Icon
              aria-hidden="true"
              className={cn(
                'h-4 w-4 shrink-0',
                ['books', 'notes', 'web-reader'].includes(id) ? 'text-level2-text'
                  : ['review', 'study-tools', 'saved-words'].includes(id) ? 'text-level3-text' : 'text-level6-text',
              )}
            />
          )}
          {(() => {
            const heading = (
              <h2
                className={cn(
                  'min-w-0 truncate font-bold text-foreground',
                  badgeInline ? 'shrink' : 'flex-1',
                  compact ? 'text-xs' : 'text-sm',
                  'leading-snug rtl:leading-6',
                )}
              >
                {titleHref ? (
                  <Link
                    href={titleHref}
                    className="rounded-sm hover:text-highlight-foreground focus-visible:text-highlight-foreground focus-visible:underline focus-visible:outline-none motion-safe:transition-colors"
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
              className="group/chevron flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground focus-visible:outline-none"
            >
              <span
                aria-hidden="true"
                className="flex size-6 items-center justify-center rounded-full motion-safe:transition-colors group-hover/chevron:bg-highlight/60 group-hover/chevron:text-highlight-foreground group-focus-visible/chevron:ring-2 group-focus-visible/chevron:ring-highlight-foreground"
              >
                <ChevronRight className="h-3 w-3 rtl:rotate-180" />
              </span>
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
