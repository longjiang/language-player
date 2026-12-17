'use client';

import type { ComponentType, ReactNode } from 'react';
import Link from 'next/link';
import { AlertCircle, LogIn } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type WidgetSkeletonVariant = 'strip' | 'grid' | 'tile' | 'lines';

/** Low-emphasis skeleton in the widget's existing footprint (no layout shift). */
export function WidgetSkeleton({
  variant = 'lines',
  className,
}: {
  variant?: WidgetSkeletonVariant;
  className?: string;
}) {
  const t = useT();
  const blocks = variant === 'strip' ? 3 : variant === 'grid' ? 4 : 1;

  return (
    <div
      className={cn('flex min-h-0 flex-1 flex-col p-3', className)}
      aria-hidden="true"
    >
      <span className="sr-only">{t('msg.loading')}</span>
      {variant === 'strip' && (
        <div className="flex min-h-0 flex-1 gap-2">
          {Array.from({ length: blocks }, (_, index) => (
            <div
              key={index}
              className="min-h-0 flex-1 animate-pulse rounded-lg bg-muted"
            />
          ))}
        </div>
      )}
      {variant === 'grid' && (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
          {Array.from({ length: blocks }, (_, index) => (
            <div key={index} className="min-h-0 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      )}
      {variant === 'tile' && (
        <div className="min-h-0 flex-1 animate-pulse rounded-lg bg-muted" />
      )}
      {variant === 'lines' && (
        <div className="flex flex-1 flex-col justify-center gap-2">
          <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
          <div className="mt-1 h-6 w-24 animate-pulse rounded-md bg-muted" />
        </div>
      )}
    </div>
  );
}

interface WidgetMessageProps {
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  message: ReactNode;
  /** Optional secondary line (e.g. an upload failure reason). */
  detail?: ReactNode;
  action?: {
    label: string;
    href?: string;
    onClick?: () => void;
  };
  tone?: 'empty' | 'error' | 'gate';
  compact?: boolean;
  className?: string;
}

/**
 * The shared compact empty / error / gate body. It stays inside the widget's
 * fixed footprint and always offers the relevant next action.
 */
export function WidgetMessage({
  icon: Icon,
  message,
  detail,
  action,
  tone = 'empty',
  compact = false,
  className,
}: WidgetMessageProps) {
  const actionClass = buttonVariants({
    variant: tone === 'error' ? 'outline' : 'default',
    size: 'xs',
    className: 'min-h-8 max-w-full',
  });

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-3 text-center',
        compact ? 'py-2' : 'py-3',
        className,
      )}
    >
      {Icon && (
        <Icon
          aria-hidden={true}
          className={cn('shrink-0 text-muted-foreground/70', compact ? 'h-5 w-5' : 'h-6 w-6')}
        />
      )}
      <p className="max-w-full text-xs leading-snug text-muted-foreground">{message}</p>
      {detail && (
        <p className="max-w-full text-[11px] leading-snug text-destructive">{detail}</p>
      )}
      {action && (
        action.href ? (
          <Link href={action.href} className={actionClass}>
            {action.label}
          </Link>
        ) : (
          <Button
            type="button"
            variant={tone === 'error' ? 'outline' : 'default'}
            size="xs"
            className="min-h-8"
            onClick={action.onClick}
          >
            {action.label}
          </Button>
        )
      )}
    </div>
  );
}

/** Error is never empty (SPEC-146 § Empty, loading, error and account states). */
export function WidgetErrorState({
  onRetry,
  message,
  compact = false,
  className,
}: {
  onRetry: () => void;
  message?: string;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <WidgetMessage
      icon={AlertCircle}
      tone="error"
      message={message ?? t('dashboard.load_failed')}
      action={{ label: t('action.retry'), onClick: onRetry }}
      compact={compact}
      className={className}
    />
  );
}

/** Signed-out account-backed widgets show sign-in instead of a false empty state. */
export function WidgetSignInState({
  onSignIn,
  message,
  compact = false,
  className,
}: {
  onSignIn: () => void;
  message?: string;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <WidgetMessage
      icon={LogIn}
      tone="gate"
      message={message ?? t('dashboard.sign_in_prompt')}
      action={{ label: t('action.sign_in'), onClick: onSignIn }}
      compact={compact}
      className={className}
    />
  );
}
