export default function SearchLoading() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:py-12">
      {/* Header skeleton */}
      <div className="mb-2 h-9 w-48 motion-safe:animate-pulse rounded-lg bg-card" />
      <div className="mb-8 h-5 w-72 max-w-full motion-safe:animate-pulse rounded-lg bg-card" />

      {/* Search bar skeleton */}
      <div className="mt-6 flex gap-2 rounded-2xl bg-card p-3">
        <div className="h-11 flex-1 motion-safe:animate-pulse rounded-lg bg-muted" />
        <div className="h-11 w-24 motion-safe:animate-pulse rounded-lg bg-muted" />
      </div>

      {/* Tag cloud skeleton */}
      <div className="mt-6 flex flex-wrap gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-9 motion-safe:animate-pulse rounded-full bg-card"
            style={{ width: `${60 + (i * 17) % 80}px` }}
          />
        ))}
      </div>
    </div>
  );
}
