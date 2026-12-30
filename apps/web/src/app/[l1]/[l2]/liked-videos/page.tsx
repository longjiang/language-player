'use client';

import { PageHeading } from '@/components/ui/page-heading';
import { PageLoading } from '@/components/ui/page-state';
import { focusRing, feedback, panel } from '@/components/ui/presentation';
import { coverImage, PlayCue } from '@/components/ui/media-preview';

import Link from 'next/link';
import {
  ArrowLeft,
  Clock,
  Heart,
} from 'lucide-react';
import type { LikedVideo, YouTubeVideo } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useVideoPlayer } from '@/providers/video-player-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';

function formatDate(date?: string | null): string {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function LikedVideosPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const {
    loaded,
    isSignedIn,
    getLikedVideos,
    unlikeVideo,
  } = useUserLibraryContext();
  const { playVideo } = useVideoPlayer();

  const liked = getLikedVideos(l2Code);

  const handlePlay = (item: LikedVideo, index: number) => {
    const queue: YouTubeVideo[] = liked.map((like) => ({
      youtube_id: like.youtube_id,
      id: String(like.id),
      title: like.title,
    }));
    playVideo(queue[index]!, queue, 'recommended');
  };

  return (
    <div className="lp-workspace mx-auto max-w-4 px-4 py-5 sm:py-8">
      <Link
        href={`/${l1.code}/${l2.code}/profile`}
        className={`mb-3 inline-flex items-center gap-1 rounded text-sm text-muted-foreground hover:text-highlight-foreground ${focusRing}`}
      >
        <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden />
        {t('title.profile')}
      </Link>
      <PageHeading icon={Heart}>{t('title.liked_videos')}</PageHeading>

      {!isSignedIn ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card p-6 text-center sm:p-12">
          <Heart className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.not_authenticated')}</p>
          <Link href="/login" className="mt-3 inline-block text-sm font-medium text-highlight-foreground hover:underline">
            {t('action.log_in')}
          </Link>
        </div>
      ) : !loaded ? (
        <PageLoading />
      ) : liked.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card p-6 text-center sm:p-12">
          <Heart className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.no_liked_videos')}</p>
        </div>
      ) : (
        <div className={`divide-y divide-border p-1.5 ${panel}`}>
          {liked.map((item, index) => (
            <div
              key={`${item.id}-${item.youtube_id}`}
              className="flex items-center gap-1 p-1"
            >
              <button
                type="button"
                onClick={() => handlePlay(item, index)}
                className={`group/tile flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-start hover:bg-muted sm:gap-4 sm:p-3 ${feedback} ${focusRing}`}
              >
                <span className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-36">
                  <img src={youtubeThumbnail(item.youtube_id)} alt="" className={coverImage} loading="lazy" />
                  <PlayCue small />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="sr-only">{t('a11y.play')} </span>
                  <span lang={l2.code} dir="auto" className="line-clamp-2 text-sm font-semibold group-hover/tile:text-highlight-foreground sm:text-base">
                    {item.title ?? t('label.untitled_video')}
                  </span>
                  {(item.created_on ?? item.createdOn) && (
                    <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock aria-hidden className="size-3" />
                      {formatDate(item.created_on ?? item.createdOn)}
                    </span>
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void unlikeVideo(item)}
                className={`grid size-11 shrink-0 place-items-center rounded-xl text-destructive hover:bg-destructive/10 ${feedback} ${focusRing}`}
                aria-label={t('action.unlike_video')}
                title={t('action.unlike_video')}
              >
                <Heart className="h-4 w-4 fill-current" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
