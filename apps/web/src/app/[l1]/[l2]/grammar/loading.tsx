/**
 * Loading skeleton for the grammar browser (SPEC-119 § States): eight rows
 * while the server fetch resolves. The page itself is prerendered from the
 * cached fetch, so this is the client transition, not the first paint.
 */
export default function GrammarLoading() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      <div className="mb-4 h-6 w-32 animate-pulse rounded bg-muted" />
      <div className="mb-3 flex gap-1.5">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="h-5 w-10 animate-pulse rounded-full bg-muted" />
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-border px-3 py-3 last:border-b-0">
            <div className="h-3 w-12 animate-pulse rounded bg-muted" />
            <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
            <div className="h-4 w-12 animate-pulse rounded-full bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
