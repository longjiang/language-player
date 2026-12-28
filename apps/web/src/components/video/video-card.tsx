'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Play, Film } from 'lucide-react';
import type { YouTubeVideo } from '@langplayer/shared';
import {
  getLevelFromDifficulty,
  formatNumericLevel,
  primaryScale,
  youTubeCategoryLabel,
} from '@langplayer/shared';
import { levelBgClass } from '@/lib/level-colors';
import { youtubeThumbnail } from '@/lib/video-service';
import { displayLanguageName } from '@/lib/language-data';
import { useLanguage } from '@/providers/language-provider';
import { useVideoPlayer } from '@/providers/video-player-provider';
import { useT } from '@/hooks/use-t';
import { useDifficultyProfile } from '@/hooks/use-difficulty-profile';
import { ChannelActionsMenu } from './channel-actions-menu';
import { baseCode, type QueueType } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { createChannelTitleLookup } from '@langplayer/api-client';

const lookupTitle = createChannelTitleLookup(async (l2) => {
  const res = await fetch(`/api/channels?l2=${encodeURIComponent(l2)}`);
  if (!res.ok) throw new Error(res.statusText);
  return (await res.json()).channels;
});

interface VideoCardProps {
  video: YouTubeVideo;
  /** When provided, clicking uses the player queue instead of plain navigation */
  videos?: YouTubeVideo[];
  queueType?: QueueType;
  /** Layout variant: 'card' (default, full thumbnail card) or 'list' (compact row) */
  layout?: 'card' | 'list';
  /** Highlight as current/active video in list */
  isActive?: boolean;
  /** Hide the "..." actions menu (e.g. clean tv-show queue rows). Default: true. */
  showActionsMenu?: boolean;
}

export function formatDuration(seconds: number | string | undefined): string {
  if (seconds == null || seconds === '') return '';
  let num: number;
  if (typeof seconds === 'string') {
    // Try ISO 8601: PT1H23M45S → seconds
    const m = seconds.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
    if (m) {
      num = (parseInt(m[1] ?? '0') * 3600) + (parseInt(m[2] ?? '0') * 60) + parseFloat(m[3] ?? '0');
    } else {
      num = parseFloat(seconds);
    }
    if (isNaN(num)) return '';
  } else {
    num = seconds;
  }
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatViews(views: number | undefined, locale: string): string {
  if (!views) return '';
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(views);
}

export function VideoCard({ video, videos, queueType, layout = 'card', isActive, showActionsMenu = true }: VideoCardProps) {
  const { l1, l2 } = useLanguage();
  const { playVideo } = useVideoPlayer();
  const t = useT();
  const profiles = useDifficultyProfile();
  const channelId = layout === 'card' ? video.channel_id : undefined;
  const language = baseCode(l2.code);
  const [channel, setChannel] = useState<{ id: string; language: string; title: string }>();
  const [failedAvatar, setFailedAvatar] = useState<string>();
  useEffect(() => {
    if (!channelId) return;
    let cancelled = false;
    void lookupTitle(language, channelId).then((title) => {
      if (!cancelled && title) setChannel({ id: channelId, language, title });
    });
    return () => { cancelled = true; };
  }, [channelId, language]);
  const channelTitle = channel && channel.id === channelId && channel.language === language
    ? channel.title : undefined;
  const avatar = channelId && failedAvatar !== channelId
    ? `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channelId)}`
    : undefined;
  // SPEC-138: a cover that fails to load renders a muted tile instead of a
  // broken image. Tracked by id (not a boolean) so a recycled card never shows
  // the previous video's failure.
  const [failedCoverId, setFailedCoverId] = useState<string | null>(null);
  const coverFailed = failedCoverId === video.youtube_id;
  const level = getLevelFromDifficulty(video.difficulty, profiles?.[l2.code]);
  const duration = formatDuration(video.duration);
  const views = formatViews(video.views, l1.code);
  // SPEC-140: the card names the video's category and locale as plain text
  // next to the views. Both are resolved at render time, so the labels follow
  // the interface language without a refetch; missing values render nothing.
  const categoryLabel =
    video.category != null
      ? youTubeCategoryLabel(Number(video.category), t, (id) =>
          t('label.category_n', { n: id }),
        )
      : null;
  const localeLabel = video.locale ? displayLanguageName(video.locale, l1.code) : null;

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (videos && videos.length > 0) {
        e.preventDefault();
        playVideo(video, videos, queueType ?? 'recommended');
      }
    },
    [video, videos, queueType, playVideo],
  );

  const href = `/${l1.code}/${l2.code}/watch/${video.youtube_id}`;

  const content = layout === 'list' ? (
    <div
      className={`flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
        isActive
          ? 'border-primary/50 bg-primary/5'
          : 'border-transparent hover:border-border hover:bg-muted/50'
      }`}
    >
      <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded bg-muted">
        {coverFailed ? (
          <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
            <Film className="h-5 w-5 text-muted-foreground" />
          </div>
        ) : (
          <img
            src={youtubeThumbnail(video.youtube_id)}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => setFailedCoverId(video.youtube_id)}
          />
        )}
        {level != null && (
          <span
            className={`absolute left-1 top-1 rounded px-1 py-0 text-[10px] font-bold text-primary-foreground ${levelBgClass(level)}`}
          >
            {formatNumericLevel(level, primaryScale(l2.code)).short}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-xs font-medium ${isActive ? 'text-primary' : ''}`}>
          {video.title ?? t('label.untitled_video')}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
          {duration && <span className="shrink-0">{duration}</span>}
          {views && <span className="shrink-0">{views}</span>}
          {categoryLabel && (
            <>
              <span className="shrink-0" aria-hidden="true">·</span>
              <span className="truncate">{categoryLabel}</span>
            </>
          )}
          {localeLabel && (
            <>
              <span className="shrink-0" aria-hidden="true">·</span>
              <span className="truncate">{localeLabel}</span>
            </>
          )}
        </div>
      </div>
      {showActionsMenu && <ChannelActionsMenu channelId={video.channel_id} video={video} />}
    </div>
  ) : (
    <VideoCardTile title={video.title ?? t('label.untitled_video')} thumbnailAlt={video.title ?? t('a11y.video_thumbnail')}
      thumbnail={youtubeThumbnail(video.youtube_id)} duration={duration} level={level} l2Code={l2.code}
      coverFailed={coverFailed} onCoverError={() => setFailedCoverId(video.youtube_id)}
      actions={showActionsMenu ? <ChannelActionsMenu channelId={video.channel_id} video={video} /> : undefined}>
        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          {avatar && <img src={avatar} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-full bg-muted object-cover" onError={() => setFailedAvatar(channelId)} />}
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center">
              {channelTitle && <span className="truncate font-medium text-foreground">{channelTitle}</span>}
              {views && <span className="shrink-0 whitespace-pre">{channelTitle ? ' · ' : ''}{t('label.views_count', { count: views })}</span>}
            </div>
            <div className="truncate">{[categoryLabel, localeLabel].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
    </VideoCardTile>
  );

  if (videos && videos.length > 0) {
    return (
      <a href={href} onClick={handleClick}>
        {content}
      </a>
    );
  }

  return <Link href={href}>{content}</Link>;
}

/** Provider-free presentation used by Explore and the public curated demo. */
export function VideoCardTile({ title, thumbnailAlt, thumbnail, duration, level, l2Code, coverFailed, onCoverError, actions, children, compact = false }: {
  title: string; thumbnailAlt: string; thumbnail: string; duration?: string; level?: number; l2Code: string;
  coverFailed?: boolean; onCoverError?: () => void; actions?: ReactNode; children?: ReactNode; compact?: boolean;
}) {
  return (
    <div className="group relative overflow-hidden rounded-xl border border-border bg-card transition-all hover:border-primary/30 hover:shadow-lg">
      <div className="relative aspect-video overflow-hidden bg-muted">
        {coverFailed ? <div className="flex h-full w-full items-center justify-center" aria-hidden="true"><Film className="h-8 w-8 text-muted-foreground" /></div> :
          <img src={thumbnail} alt={thumbnailAlt} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" loading="lazy" onError={onCoverError} />}
        <div className="absolute inset-0 flex items-center justify-center bg-foreground/0 text-background transition-colors group-hover:bg-foreground/20">
          <Play className="h-12 w-12 opacity-0 transition-opacity group-hover:opacity-100" fill="currentColor" />
        </div>
        {duration && <span className="absolute bottom-2 right-2 rounded bg-foreground/80 px-1.5 py-0.5 text-xs font-medium text-background">{duration}</span>}
        {level != null && <span className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-xs font-bold text-primary-foreground ${levelBgClass(level)}`}>{formatNumericLevel(level, primaryScale(l2Code)).short}</span>}
      </div>
      <div className={compact ? 'p-2' : 'p-3'}>
        <div className="flex items-start justify-between gap-1">
          <h3 className={`line-clamp-2 font-medium leading-snug group-hover:text-primary ${compact ? 'text-xs' : 'text-sm'}`}>{title}</h3>
          {actions}
        </div>
        {children}
      </div>
    </div>
  );
}
