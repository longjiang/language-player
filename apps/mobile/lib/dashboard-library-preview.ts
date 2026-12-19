import type { LikedVideo, Playlist } from '@langplayer/shared';
import type { PreviewImage } from './dashboard-preview-cache';
import { videoCoverUrl } from './video-thumbnail';

export type LibraryPreviewResult<T> =
  | { status: 'ready'; items: T[] }
  | { status: 'error' }
  | { status: 'loading' };

export type PlaylistCard = {
  id: Playlist['id'];
  title: string;
  count: number;
  coverVideo?: string;
  duration?: number | string;
};
export type LikedCard = Pick<LikedVideo, 'id' | 'youtube_id' | 'title' | 'duration'>;

export function playlistCards(rows: Playlist[]): PlaylistCard[] {
  return rows.map(({ id, title, videos }) => ({
    id, title, count: videos.length, coverVideo: videos[0]?.youtube_id || undefined, duration: videos[0]?.duration,
  }));
}
export function likedCards(rows: LikedVideo[]): LikedCard[] {
  return rows.filter(({ youtube_id }) => !!youtube_id).map(({ id, youtube_id, title, duration }) => ({ id, youtube_id, title, duration }));
}

export function playlistPreviewImages(cards: PlaylistCard[]): PreviewImage[] {
  return cards.flatMap((card) => card.coverVideo ? [{ id: card.coverVideo, url: videoCoverUrl(card.coverVideo) }] : []);
}
export function likedPreviewImages(cards: LikedCard[]): PreviewImage[] {
  return cards.map((card) => ({ id: card.youtube_id, url: videoCoverUrl(card.youtube_id) }));
}

/** An explicit server empty result outranks stored cards, but a failure never does. */
export function resolveLibraryPreview<T>(offline: boolean, result: LibraryPreviewResult<T>, cached?: T[]) {
  const fresh = !offline && result.status === 'ready';
  const items = fresh ? result.items : cached;
  return {
    items,
    offlineEmpty: offline && items === undefined,
    saved: !fresh && !!items?.length,
    loading: !offline && items === undefined && result.status === 'loading',
    error: !offline && items === undefined && result.status === 'error',
  };
}
