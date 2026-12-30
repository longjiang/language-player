import { panel } from '@/components/ui/presentation';

export const videoGrid = 'grid gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

export function VideoGridSkeleton() {
  return (
    <div className={videoGrid} aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className={`overflow-hidden ${panel}`}>
          <div className="aspect-video bg-muted motion-safe:animate-pulse" />
          <div className="space-y-3 p-4">
            <div className="h-4 w-4/5 rounded bg-muted" />
            <div className="h-3 w-1/2 rounded bg-muted" />
            <div className="flex items-center gap-2">
              <div className="size-8 rounded-full bg-muted" />
              <div className="h-3 w-1/3 rounded bg-muted" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
