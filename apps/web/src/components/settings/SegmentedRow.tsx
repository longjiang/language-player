'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { feedback, focusRing } from '@/components/ui/presentation';

interface SegmentedRowProps<T extends string | boolean> {
  label: string;
  hideLabel?: boolean;
  options: { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
}

export function SegmentedRow<T extends string | boolean>({
  label, hideLabel, options, value, onChange,
}: SegmentedRowProps<T>) {
  return (
    <fieldset className="min-w-0">
      <legend className={hideLabel ? 'sr-only' : 'mb-2 text-sm font-medium'}>{label}</legend>
      <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-border bg-muted p-1">
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <button
            key={String(option)}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex min-h-9 min-w-0 flex-auto items-center justify-center gap-2 rounded-lg px-2 py-1.5 text-sm [overflow-wrap:anywhere] sm:px-3',
              feedback, focusRing,
              value === option
                ? 'bg-card font-semibold text-highlight-foreground shadow-sm ring-1 ring-border'
                : 'font-medium text-muted-foreground hover:bg-card/60 hover:text-foreground',
            )}
          >
            {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
