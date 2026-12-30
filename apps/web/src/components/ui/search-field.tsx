'use client';

import { forwardRef } from 'react';
import { Search, X } from 'lucide-react';
import { Input, type InputProps } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Search/filter field: the leading search and trailing clear affordances sit
 * inside the same visible input. Physical sides are intentionally stable in
 * both LTR and RTL interfaces; the text itself inherits its normal direction.
 * Submission, autocomplete and filter state belong to the caller.
 */
export interface SearchFieldProps extends InputProps {
  value: string;
  onClear: () => void;
  clearLabel: string;
  wrapperClassName?: string;
}

export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(
  ({ value, onClear, clearLabel, wrapperClassName, className, disabled, readOnly, placeholder,
    'aria-label': ariaLabel, ...props }, ref) => (
    <div className={cn('group/search relative min-w-0', wrapperClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground group-focus-within/search:text-highlight-foreground motion-safe:transition-colors"
      />
      <Input
        {...props}
        ref={ref}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        disabled={disabled}
        readOnly={readOnly}
        className={cn(className, 'pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden')}
      />
      {!!value && !disabled && !readOnly && (
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={event => {
            // Clearing unmounts the button. Return keyboard users to the
            // field before the caller updates the value or moves focus.
            if (event.currentTarget === document.activeElement) {
              event.currentTarget.parentElement?.querySelector('input')?.focus({ preventScroll: true });
            }
            onClear();
          }}
          aria-label={clearLabel}
          title={clearLabel}
          className="absolute inset-y-0.5 right-0.5 flex w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-highlight/40 hover:text-highlight-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-highlight-foreground motion-safe:transition-colors"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  ),
);
SearchField.displayName = 'SearchField';
