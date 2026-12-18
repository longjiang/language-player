import { Play } from 'lucide-react';
import { formatDuration } from '@langplayer/utils';
import { cn } from '@/lib/utils';

/** Parse numeric seconds or ISO-8601 duration (PT1H23M45S) into seconds. */
export function videoDurationSeconds(
  duration: number | string | null | undefined,
): number | null {
  if (duration == null || duration === '') return null;
  if (typeof duration === 'number') {
    return Number.isFinite(duration) && duration > 0 ? duration : null;
  }
  const iso = String(duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (iso) {
    const total =
      parseInt(iso[1] ?? '0', 10) * 3600
      + parseInt(iso[2] ?? '0', 10) * 60
      + parseFloat(iso[3] ?? '0');
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  const parsed = parseFloat(String(duration));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const badgeClass =
  'pointer-events-none absolute rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums';

/** Duration chip over a video thumbnail (bottom-right). */
export function VideoDurationBadge({
  duration,
  className,
}: {
  duration: number | string | null | undefined;
  className?: string;
}) {
  const seconds = videoDurationSeconds(duration);
  if (seconds == null) return null;
  return (
    <span
      className={cn(
        badgeClass,
        'end-1.5 bottom-1.5 bg-background/85 text-foreground backdrop-blur-sm',
        className,
      )}
    >
      {formatDuration(seconds)}
    </span>
  );
}

/** Playlist count chip: play icon + number, over the cover thumbnail. */
export function PlaylistCountBadge({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        badgeClass,
        'start-1.5 bottom-1.5 inline-flex items-center gap-0.5 bg-background/85 text-foreground backdrop-blur-sm',
        className,
      )}
    >
      <Play aria-hidden="true" className="h-2.5 w-2.5 fill-current" />
      {count}
    </span>
  );
}
