'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { coverImage, PlayCue } from '@/components/ui/media-preview';
import { interactivePanel } from '@/components/ui/presentation';
import { Film } from 'lucide-react';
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

  // Stretch the title link over the tile, leaving the menu as a separate
  // keyboard target. Queue navigation and direct links share the same hit area.
  const label = video.title || t('label.untitled_video');
  const linkStyle = 'after:absolute after:inset-0 after:z-[1] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-highlight-foreground';
  const title = videos?.length
    ? <a href={href} className={linkStyle} onClick={handleClick}>{label}</a>
    : <Link href={href} className={linkStyle}>{label}</Link>;
  const actions = showActionsMenu && <ChannelActionsMenu channelId={video.channel_id} video={video} />;

  return layout === 'list' ? (
    <div
      className={`relative isolate flex items-center gap-3 overflow-hidden rounded-lg border px-3 py-2 motion-safe:transition-colors ${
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
        <p lang={l2.code} dir="auto" className={`truncate text-xs font-medium ${isActive ? 'text-highlight-foreground' : ''}`}>
          {title}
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
      {actions}
    </div>
  ) : (
    <VideoCardTile title={title} thumbnailAlt=""
      thumbnail={youtubeThumbnail(video.youtube_id)} duration={duration} level={level} l2Code={l2.code}
      coverFailed={coverFailed} onCoverError={() => setFailedCoverId(video.youtube_id)}
      actions={actions}>
        <div className="mt-auto flex items-center gap-2.5 text-xs text-muted-foreground">
          {avatar && <img src={avatar} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-full bg-muted object-cover" onError={() => setFailedAvatar(channelId)} />}
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center">
              {channelTitle && <span lang={l2.code} dir="auto" className="truncate font-semibold text-foreground">{channelTitle}</span>}
              {views && <span className="shrink-0 whitespace-pre">{channelTitle ? ' · ' : ''}{t('label.views_count', { count: views })}</span>}
            </div>
            <div className="truncate">{[categoryLabel, localeLabel].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
    </VideoCardTile>
  );
}

/** Provider-free presentation used by Explore and the public curated demo. */
export function VideoCardTile({ title, thumbnailAlt, thumbnail, duration, level, l2Code, coverFailed, onCoverError, actions, children, compact = false }: {
  title: ReactNode; thumbnailAlt: string; thumbnail: string; duration?: string; level?: number; l2Code: string;
  coverFailed?: boolean; onCoverError?: () => void; actions?: ReactNode; children?: ReactNode; compact?: boolean;
}) {
  return (
    <div className={`group/tile relative isolate flex h-full min-w-0 flex-col overflow-hidden ${interactivePanel}`}>
      <div className="relative aspect-video shrink-0 overflow-hidden bg-muted">
        {coverFailed ? <div className="flex h-full w-full items-center justify-center" aria-hidden="true"><Film className="h-8 w-8 text-muted-foreground" /></div> :
          <img src={thumbnail} alt={thumbnailAlt} className={coverImage} loading="lazy" onError={onCoverError} />}
        <PlayCue />
        {duration && <span className="absolute bottom-2.5 end-2.5 rounded-md bg-surface-dark/90 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground">{duration}</span>}
        {level != null && <span className={`absolute start-2.5 top-2.5 rounded-md px-2 py-0.5 text-xs font-bold text-primary-foreground ${levelBgClass(level)}`}>{formatNumericLevel(level, primaryScale(l2Code)).short}</span>}
      </div>
      <div className={compact ? 'p-2' : 'flex flex-1 flex-col gap-3 p-4'}>
        <div className="flex items-start justify-between gap-1">
          <h3 lang={l2Code} dir="auto" className={`line-clamp-2 text-start font-semibold leading-snug [overflow-wrap:anywhere] motion-safe:transition-colors group-hover/tile:text-highlight-foreground focus-within:text-highlight-foreground ${compact ? 'text-xs' : 'text-base'}`}>{title}</h3>
          {actions}
        </div>
        {children}
      </div>
    </div>
  );
}
