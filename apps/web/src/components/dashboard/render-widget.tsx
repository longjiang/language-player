import type { DashboardWidgetId, DashboardWidgetSize } from '@langplayer/shared';
import { ContinueWatchingWidget } from '@/components/dashboard/continue-watching-widget';
import { ExploreMediaWidget } from '@/components/dashboard/explore-media-widget';
import { PlaylistsWidget } from '@/components/dashboard/playlists-widget';
import { LikedVideosWidget } from '@/components/dashboard/liked-videos-widget';
import { StudyTimeWidget } from '@/components/dashboard/study-time-widget';
import { ReviewWidget } from '@/components/dashboard/review-widget';
import { ImageReaderWidget } from '@/components/dashboard/image-reader-widget';
import { BooksWidget } from '@/components/dashboard/books-widget';
import { WebReaderWidget } from '@/components/dashboard/web-reader-widget';
import { TvShowsWidget } from '@/components/dashboard/tv-shows-widget';
import { LiveTvWidget } from '@/components/dashboard/live-tv-widget';
import { ChannelsWidget } from '@/components/dashboard/channels-widget';
import { NotesWidget } from '@/components/dashboard/notes-widget';
import { AiChatWidget } from '@/components/dashboard/ai-chat-widget';
import { SavedWordsWidget } from '@/components/dashboard/saved-words-widget';
import { StudyToolsWidget } from '@/components/dashboard/study-tools-widget';

export function renderWidget(
  id: DashboardWidgetId,
  refreshToken: number,
  profileLevel: number | undefined,
  size: DashboardWidgetSize,
) {
  const shared = { refreshToken, profileLevel, size };
  switch (id) {
    case 'continue-watching':
      return <ContinueWatchingWidget {...shared} />;
    case 'explore-media':
      return <ExploreMediaWidget {...shared} />;
    case 'playlists':
      return <PlaylistsWidget {...shared} />;
    case 'liked-videos':
      return <LikedVideosWidget {...shared} />;
    case 'study-time':
      return <StudyTimeWidget {...shared} />;
    case 'review':
      return <ReviewWidget {...shared} />;
    case 'image-reader':
      return <ImageReaderWidget {...shared} />;
    case 'books':
      return <BooksWidget {...shared} />;
    case 'web-reader':
      return <WebReaderWidget {...shared} />;
    case 'tv-shows':
      return <TvShowsWidget {...shared} />;
    case 'live-tv':
      return <LiveTvWidget {...shared} />;
    case 'channels':
      return <ChannelsWidget {...shared} />;
    case 'notes':
      return <NotesWidget {...shared} />;
    case 'ai-chat':
      return <AiChatWidget {...shared} />;
    case 'saved-words':
      return <SavedWordsWidget {...shared} />;
    case 'study-tools':
      return <StudyToolsWidget {...shared} />;
  }
}
