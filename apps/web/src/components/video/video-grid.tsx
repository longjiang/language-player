import type { YouTubeVideo } from '@langplayer/shared';
import type { QueueType } from '@langplayer/utils';
import { videoGrid } from './video-grid-skeleton';
import { VideoCard } from './video-card';

interface VideoGridProps {
  videos: YouTubeVideo[];
  /** When provided, enables queue navigation when clicking cards */
  queueType?: QueueType;
}

export function VideoGrid({ videos, queueType }: VideoGridProps) {
  if (videos.length === 0) return null;

  return (
    <div className={videoGrid}>
      {videos.map((video) => (
        <VideoCard
          key={video.youtube_id}
          video={video}
          videos={videos}
          queueType={queueType}
        />
      ))}
    </div>
  );
}
