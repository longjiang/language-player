'use client';

import { useT } from '@/hooks/use-t';

/**
 * First-paint skeleton for Study → Word List (SPEC-126 § States).
 *
 * Shared by the route's `loading.tsx` and `WordListBrowser`'s own first fetch,
 * so a navigation and the client fetch show the same chrome: title, level
 * pills, search row and a grid of card placeholders. The grid matches the real
 * one (1 / 2 / 3 / 4 columns), so the page does not jump when the words land.
 *
 * The skeleton is data-free, so it can render before the Flask endpoint has
 * answered — the point of the SPEC-126 2026-12-11 amendment.
 */
export function WordListSkeleton() {
  const t = useT();

  return (
    <div
      className="mx-auto w-full max-w-7xl px-4 py-6"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">{t('msg.loading')}</span>

      <div className="mb-4 h-8 w-40 animate-pulse rounded bg-muted" />

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {Array.from({ length: 8 }, (_, i) => (
          <div
            key={i}
            className="h-5 w-12 animate-pulse rounded-full bg-muted"
            style={{ width: `${36 + (i % 3) * 12}px` }}
          />
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="h-8 min-w-0 flex-1 animate-pulse rounded-md bg-muted" />
        <div className="h-8 w-28 animate-pulse rounded-md bg-muted" />
        <div className="h-8 w-24 animate-pulse rounded-md bg-muted" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div
            key={i}
            className="rounded-lg border border-border bg-card p-3 shadow-sm"
          >
            <div className="mb-3 h-6 w-2/3 animate-pulse rounded bg-muted" />
            <div className="mb-2 h-3 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-3 w-4/6 animate-pulse rounded bg-muted" />
            <div className="mt-4 h-3 w-1/3 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
