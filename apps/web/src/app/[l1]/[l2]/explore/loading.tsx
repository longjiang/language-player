import { VideoGridSkeleton } from '@/components/video/video-grid-skeleton';

export default function ExploreLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:py-8" aria-busy="true">
      <div className="mb-5 h-10 w-64 max-w-full rounded-xl bg-card sm:mb-6 sm:h-12" />
      <div className="mb-4 flex flex-wrap gap-2">
        {Array.from({ length: 9 }, (_, index) => (
          <div key={index} className="h-8 w-20 rounded-full bg-card" />
        ))}
      </div>
      <div className="mb-5 h-9 w-64 max-w-full rounded-xl bg-card" />
      <VideoGridSkeleton />
    </div>
  );
}
