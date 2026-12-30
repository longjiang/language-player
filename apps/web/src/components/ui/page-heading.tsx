import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PageHeadingProps {
  icon: LucideIcon;
  children: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}

export function PageHeading({ icon: Icon, children, description, actions, compact }: PageHeadingProps) {
  const icon = (
    <span className={cn('lp-page-icon grid shrink-0 place-items-center', compact ? 'size-8 rounded-lg' : 'size-10 rounded-xl sm:size-12 sm:rounded-2xl')}>
      <Icon aria-hidden className={compact ? 'size-[18px]' : 'size-5 sm:size-6'} />
    </span>
  );
  const title = (
    <h1 className={cn('lp-page-title min-w-0 text-balance font-bold [overflow-wrap:anywhere]', compact ? 'flex-1 text-lg sm:text-xl' : 'text-2xl sm:text-3xl')}>
      {children}
    </h1>
  );
  if (compact && !description) {
    return (
      <div className="mb-4 flex items-center gap-2.5">
        {icon}
        {title}
        {actions}
      </div>
    );
  }
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3', compact ? 'mb-4' : 'mb-5 sm:mb-6')}>
      <div className={cn('flex min-w-0 items-center', compact ? 'flex-1 gap-2.5' : 'gap-3 sm:gap-4')}>
        {icon}
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {title}
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}
