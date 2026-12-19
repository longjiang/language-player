'use client';

import { useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Heart, Play } from 'lucide-react';
import type { LikedVideo } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink,
  DashboardSavedPreview, useDashboardLibraryFeed } from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { VideoDurationBadge } from './video-badges';

type LikedCard = Pick<LikedVideo, 'youtube_id' | 'title' | 'duration'>;

/**
 * Liked Videos — 1×1 is one 16:9 thumbnail per page; the 2×1 variant pairs a
 * 16:9 thumbnail on the left with the title on the right, two videos at once.
 */
export function LikedVideosWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status, data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { loaded, isSignedIn, getLikedVideos, likesError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2.code);
  const cards = useMemo<LikedCard[]>(() => getLikedVideos(l2Code).map(item => ({
    youtube_id: item.youtube_id, title: item.title, duration: item.duration,
  })), [getLikedVideos, l2Code]);
  const listHref = `/${l1.code}/${l2.code}/liked-videos`;
  const exploreHref = `/${l1.code}/${l2.code}/explore`;
  const wide = size?.cols === 2;
  const signedIn = status === 'authenticated' && isSignedIn;
  const preview = useDashboardLibraryFeed({
    widget: 'liked-videos', feed: JSON.stringify([session?.user?.id, l1.code, l2.code]),
    items: cards, limit: wide ? 2 : 1, signedIn, loaded, failed: !!likesError, refreshToken, refresh,
  });

  return (
    <DashboardWidgetShell
      id="liked-videos"
      title={t('title.liked_videos')}
      titleHref={preview.online ? listHref : undefined}
      icon={Heart}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      {status === 'loading' || preview.loading ? (
        <WidgetSkeleton variant="tile" />
      ) : preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : preview.error ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : preview.items.length === 0 ? (
        <WidgetMessage
          compact
          icon={Heart}
          message={t('msg.no_liked_videos')}
          action={preview.online ? { label: t('action.find_videos_to_like'), href: exploreHref } : undefined}
        />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`liked-videos:${l2Code}`}
          ariaLabel={t('title.liked_videos')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems, pageIndex) => {
            const content = pageItems.map(item => (
              <LikedCardTile key={item.youtube_id} item={item} l1Code={l1.code} l2Code={l2.code} wide={wide}
                online={preview.online} persist={pageIndex === 0} preferSaved={preview.savedCue} />
            ));
            return wide ? <div className="flex h-full min-h-0 flex-col gap-1 px-1 py-1">{content}</div> : content;
          }}
        />
      )}
      <DashboardSavedPreview show={preview.savedCue} />
    </DashboardWidgetShell>
  );
}

function LikedCardTile({ item, l1Code, l2Code, wide, online, persist, preferSaved }: {
  item: LikedCard; l1Code: string; l2Code: string; wide: boolean;
  online: boolean; persist: boolean; preferSaved: boolean;
}) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <DashboardRemoteLink
      enabled={online}
      href={`/${l1Code}/${l2Code}/watch/${item.youtube_id}`}
      label={title}
      className={wide
        ? 'group/liked flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        : 'group/liked flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'}
    >
      <span className={wide
        ? 'relative flex aspect-video h-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted'
        : 'relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted'}>
        <DashboardPreviewImage id={`yt:${item.youtube_id}`} src={youtubeThumbnail(item.youtube_id)}
          alt={title} persist={persist} preferSaved={preferSaved}
          className="h-full w-full object-cover motion-safe:transition-transform duration-200 group-hover/liked:scale-105" />
        {online && <span className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover/liked:bg-foreground/20 group-focus-visible/liked:bg-foreground/20">
          <Play aria-hidden="true" className="h-7 w-7 fill-background text-background opacity-0 transition-opacity group-hover/liked:opacity-100 group-focus-visible/liked:opacity-100" />
        </span>}
        <VideoDurationBadge duration={item.duration} />
      </span>
      <span className={wide
        ? 'min-w-0 flex-1 truncate text-xs font-medium leading-snug'
        : 'line-clamp-1 min-w-0 px-0.5 text-xs font-medium leading-snug text-foreground'}>{title}</span>
    </DashboardRemoteLink>
  );
}
