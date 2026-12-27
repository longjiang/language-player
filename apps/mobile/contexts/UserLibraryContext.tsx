import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useUserLibrary } from '@langplayer/api-client';
import type { LikedVideo, Playlist, PlaylistVideo } from '@langplayer/shared';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { likedCards, playlistCards, type LikedCard, type PlaylistCard, type LibraryPreviewResult } from '@/lib/dashboard-library-preview';
import { logwarn } from '@/lib/logger';

type LikeTarget = {
  id?: string | number;
  youtube_id?: string;
  title?: string;
};

interface UserLibraryContextValue {
  /** True once the current L2's likes/playlists have been fetched (or failed). */
  loaded: boolean;
  isSignedIn: boolean;
  /** Current L2, owner-verified collection totals (no sorting/no extra fetch). */
  collectionCounts: { playlists: number | null; likedVideos: number | null };
  /** Per-section read errors. A failed read is never presented as an empty list. */
  likesError: string | null;
  playlistsError: string | null;
  /** Re-read likes and playlists for the current L2 (SPEC-146 refresh). */
  refresh: () => void;
  playlistPreview: LibraryPreviewResult<PlaylistCard>;
  likedPreview: LibraryPreviewResult<LikedCard>;
  getLikedVideos: (l2Code: string) => LikedVideo[];
  isLiked: (l2Code: string, video: LikeTarget) => boolean;
  likeVideo: (video: LikeTarget) => Promise<boolean>;
  unlikeVideo: (video: LikeTarget) => Promise<boolean>;
  toggleLike: (video: LikeTarget) => Promise<boolean>;
  getPlaylists: (l2Code: string) => Playlist[];
  getPlaylist: (l2Code: string, playlistId: number | string) => Promise<Playlist | null>;
  createPlaylist: (l2Code: string, title: string, videos?: PlaylistVideo[]) => Promise<Playlist | null>;
  renamePlaylist: (l2Code: string, playlistId: number | string, title: string) => Promise<boolean>;
  deletePlaylist: (l2Code: string, playlistId: number | string) => Promise<boolean>;
  addVideoToPlaylist: (l2Code: string, playlistId: number | string, video: PlaylistVideo) => Promise<boolean>;
  removeVideoFromPlaylist: (l2Code: string, playlistId: number | string, video: PlaylistVideo) => Promise<boolean>;
  isVideoInPlaylist: (playlist: Playlist, video: PlaylistVideo) => boolean;
}

const PREVIEW_LOADING = { status: 'loading' } as const;
const PREVIEW_ERROR = { status: 'error' } as const;
type DashboardRead = {
  scope: string;
  playlistPreview: LibraryPreviewResult<PlaylistCard>;
  likedPreview: LibraryPreviewResult<LikedCard>;
};

const UserLibraryContext = createContext<UserLibraryContextValue | undefined>(undefined);

function sameVideo(a: PlaylistVideo, b: PlaylistVideo): boolean {
  if (a.id != null && b.id != null && String(a.id) === String(b.id)) return true;
  if (a.youtube_id && b.youtube_id && a.youtube_id === b.youtube_id) return true;
  return false;
}

function likeMatchesVideo(like: LikedVideo, video: LikeTarget): boolean {
  if (video.id != null && String(like.id) === String(video.id)) return true;
  if (video.youtube_id && like.youtube_id && like.youtube_id === video.youtube_id) return true;
  return false;
}

function normalizePlaylist(playlist: Playlist): Playlist {
  return {
    ...playlist,
    videos: Array.isArray(playlist.videos) ? playlist.videos : [],
  };
}

/**
 * Loads and caches the authenticated user's likes + playlists for the current
 * L2 and exposes optimistic mutations on top of the Flask row APIs.
 *
 * Ported from apps/web/src/providers/user-library-provider.tsx.
 */
export function UserLibraryProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const { l2Lang } = useLanguage();
  const api = useUserLibrary();
  const offline = useEffectiveOffline();

  const userId = user?.id ?? null;
  const l2Code = l2Lang?.code ?? '';
  const isSignedIn = !authLoading && !!userId;
  const readScope = JSON.stringify([userId, l2Code]);
  const currentScope = useRef(readScope);
  currentScope.current = readScope;
  const effectiveOffline = useRef(offline);
  effectiveOffline.current = offline;
  const refreshQueued = useRef(false);
  const [dashboardRead, setDashboardRead] = useState<DashboardRead | null>(null);

  const [likesByL2, setLikesByL2] = useState<Record<string, LikedVideo[]>>({});
  const [playlistsByL2, setPlaylistsByL2] = useState<Record<string, Playlist[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [likesError, setLikesError] = useState<string | null>(null);
  const [playlistsError, setPlaylistsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const loadedL2Ref = useRef<string | null>(null);
  const loadedUserRef = useRef<string | null>(null);

  const refresh = useCallback(() => {
    if (effectiveOffline.current || refreshQueued.current) return;
    // Both dashboard widgets ask for the same shared refresh on pull/focus.
    refreshQueued.current = true;
    void Promise.resolve().then(() => {
      refreshQueued.current = false;
      if (!effectiveOffline.current) setReloadKey((key) => key + 1);
    });
  }, []);

  // Hydrate on auth/L2 change.
  useEffect(() => {
    if (authLoading) return;
    if (!userId || !l2Code) {
      setLikesByL2({});
      setPlaylistsByL2({});
      setLikesError(null);
      setPlaylistsError(null);
      setDashboardRead(null);
      loadedL2Ref.current = null;
      loadedUserRef.current = null;
      setLoaded(true);
      return;
    }

    let cancelled = false;
    if (loadedUserRef.current !== userId) {
      // A different account must never inherit the previous account's likes or
      // playlists while this request is in flight.
      setLikesByL2({});
      setPlaylistsByL2({});
      loadedL2Ref.current = null;
      setLoaded(false);
      loadedUserRef.current = userId;
    }
    // A refresh of the same L2 keeps the previous content visible instead of
    // flashing a skeleton; a new L2/user starts unloaded until its answer lands.
    if (loadedL2Ref.current !== l2Code) setLoaded(false);
    if (offline) {
      // The disk previews are read-only; the provider will read fresh server
      // data on reconnect instead of treating missing online data as empty.
      setDashboardRead(null);
      const message = 'error.offline_mode_blocked';
      setLikesError(message);
      setPlaylistsError(message);
      setLoaded(true);
      return;
    }

    (async () => {
      const [likesResult, playlistsResult] = await Promise.allSettled([
        api.getLikes(),
        api.getPlaylists(l2Code),
      ]);
      if (cancelled || currentScope.current !== readScope || effectiveOffline.current) return;

      const liked = likesResult.status === 'fulfilled' && Array.isArray(likesResult.value?.likes)
        ? likesResult.value.likes.filter((like) => like.l2Code === l2Code || like.l2 === l2Code)
        : null;
      const playlists = playlistsResult.status === 'fulfilled' && Array.isArray(playlistsResult.value?.playlists)
        ? playlistsResult.value.playlists.map(normalizePlaylist)
        : null;
      setDashboardRead({
        scope: readScope,
        likedPreview: liked ? {
          status: 'ready',
          items: likedCards([...liked].sort((a, b) =>
            (b.created_on ?? b.createdOn ?? '').localeCompare(a.created_on ?? a.createdOn ?? ''),
          )),
        } : PREVIEW_ERROR,
        playlistPreview: playlists ? { status: 'ready', items: playlistCards(playlists) } : PREVIEW_ERROR,
      });

      if (liked) {
        setLikesByL2((prev) => ({ ...prev, [l2Code]: liked }));
        setLikesError(null);
      } else {
        const error = likesResult.status === 'rejected' ? likesResult.reason : 'Invalid liked videos response';
        logwarn('[LP Mobile] Failed to load liked videos:', error);
        setLikesError(error instanceof Error ? error.message : 'Failed to load liked videos');
      }

      if (playlists) {
        setPlaylistsByL2((prev) => ({ ...prev, [l2Code]: playlists }));
        setPlaylistsError(null);
      } else {
        const error = playlistsResult.status === 'rejected' ? playlistsResult.reason : 'Invalid playlists response';
        logwarn('[LP Mobile] Failed to load playlists:', error);
        setPlaylistsError(error instanceof Error ? error.message : 'Failed to load playlists');
      }

      loadedL2Ref.current = l2Code;
      setLoaded(true);
    })();

    return () => { cancelled = true; };
  }, [api, authLoading, l2Code, offline, readScope, reloadKey, userId]);

  const getLikedVideos = useCallback((code: string): LikedVideo[] => {
    return [...(likesByL2[code] ?? [])].sort((a, b) =>
      (b.created_on ?? b.createdOn ?? '').localeCompare(a.created_on ?? a.createdOn ?? ''),
    );
  }, [likesByL2]);

  const isLiked = useCallback((code: string, video: LikeTarget): boolean => {
    return (likesByL2[code] ?? []).some((like) => likeMatchesVideo(like, video));
  }, [likesByL2]);

  const likeVideo = useCallback(async (video: LikeTarget): Promise<boolean> => {
    const id = video.id;
    if (id == null || !String(id).trim()) return false;
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return false;
    try {
      await api.likeVideo(numericId, l2Code);
      setLikesByL2((prev) => {
        const current = prev[l2Code] ?? [];
        if (current.some((like) => likeMatchesVideo(like, video))) return prev;
        const now = new Date().toISOString();
        const like: LikedVideo = {
          id,
          videoId: id,
          video_id: id,
          l2: l2Code,
          l2Code,
          youtube_id: video.youtube_id ?? '',
          title: video.title,
          created_on: now,
          createdOn: now,
        };
        return { ...prev, [l2Code]: [...current, like] };
      });
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Like failed:', err);
      return false;
    }
  }, [api, l2Code]);

  const unlikeVideo = useCallback(async (video: LikeTarget): Promise<boolean> => {
    const current = likesByL2[l2Code] ?? [];
    const like = current.find((item) => likeMatchesVideo(item, video));
    const id = like?.id ?? video.id;
    if (id == null || !String(id).trim()) return false;
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return false;

    // Optimistically remove, then roll back if the API call fails.
    setLikesByL2((prev) => ({
      ...prev,
      [l2Code]: (prev[l2Code] ?? []).filter((item) => !likeMatchesVideo(item, video)),
    }));
    const deleteL2 = like?.l2Code ?? like?.l2 ?? l2Code;
    try {
      await api.unlikeVideo(String(deleteL2), numericId);
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Unlike failed:', err);
      setLikesByL2((prev) => ({
        ...prev,
        [l2Code]: current,
      }));
      return false;
    }
  }, [api, l2Code, likesByL2]);

  const toggleLike = useCallback(async (video: LikeTarget): Promise<boolean> => {
    if (isLiked(l2Code, video)) return unlikeVideo(video);
    return likeVideo(video);
  }, [isLiked, l2Code, likeVideo, unlikeVideo]);

  const getPlaylists = useCallback((code: string): Playlist[] => {
    return playlistsByL2[code] ?? [];
  }, [playlistsByL2]);

  const getPlaylist = useCallback(async (code: string, playlistId: number | string): Promise<Playlist | null> => {
    const cached = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (cached) return cached;
    try {
      const res = await api.getPlaylist(playlistId);
      const playlist = normalizePlaylist(res.playlist);
      setPlaylistsByL2((prev) => ({
        ...prev,
        [code]: [
          ...(prev[code] ?? []).filter((p) => String(p.id) !== String(playlist.id)),
          playlist,
        ],
      }));
      return playlist;
    } catch (err) {
      logwarn('[LP Mobile] Failed to load playlist:', err);
      return null;
    }
  }, [api, playlistsByL2]);

  const createPlaylist = useCallback(async (code: string, title: string, videos: PlaylistVideo[] = []): Promise<Playlist | null> => {
    try {
      const res = await api.createPlaylist(title, code, videos);
      const playlist: Playlist = { id: res.id, title, l2: code, videos };
      setPlaylistsByL2((prev) => ({
        ...prev,
        [code]: [...(prev[code] ?? []), playlist],
      }));
      return playlist;
    } catch (err) {
      logwarn('[LP Mobile] Failed to create playlist:', err);
      return null;
    }
  }, [api]);

  const updatePlaylistState = useCallback((code: string, playlist: Playlist) => {
    setPlaylistsByL2((prev) => ({
      ...prev,
      [code]: (prev[code] ?? []).map((p) =>
        String(p.id) === String(playlist.id) ? playlist : p,
      ),
    }));
  }, []);

  const renamePlaylist = useCallback(async (code: string, playlistId: number | string, title: string): Promise<boolean> => {
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    try {
      await api.updatePlaylist(playlistId, { title });
      updatePlaylistState(code, { ...playlist, title });
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Failed to rename playlist:', err);
      return false;
    }
  }, [api, playlistsByL2, updatePlaylistState]);

  const deletePlaylist = useCallback(async (code: string, playlistId: number | string): Promise<boolean> => {
    try {
      await api.deletePlaylist(playlistId);
      setPlaylistsByL2((prev) => ({
        ...prev,
        [code]: (prev[code] ?? []).filter((p) => String(p.id) !== String(playlistId)),
      }));
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Failed to delete playlist:', err);
      return false;
    }
  }, [api]);

  const addVideoToPlaylist = useCallback(async (code: string, playlistId: number | string, video: PlaylistVideo): Promise<boolean> => {
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    if (playlist.videos.some((v) => sameVideo(v, video))) return true;
    try {
      const videos = [...playlist.videos, video];
      await api.updatePlaylist(playlistId, { videos });
      updatePlaylistState(code, { ...playlist, videos });
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Failed to add video to playlist:', err);
      return false;
    }
  }, [api, playlistsByL2, updatePlaylistState]);

  const removeVideoFromPlaylist = useCallback(async (code: string, playlistId: number | string, video: PlaylistVideo): Promise<boolean> => {
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    const videos = playlist.videos.filter((v) => !sameVideo(v, video));
    if (videos.length === playlist.videos.length) return true;
    try {
      await api.updatePlaylist(playlistId, { videos });
      updatePlaylistState(code, { ...playlist, videos });
      return true;
    } catch (err) {
      logwarn('[LP Mobile] Failed to remove video from playlist:', err);
      return false;
    }
  }, [api, playlistsByL2, updatePlaylistState]);

  const isVideoInPlaylist = useCallback((playlist: Playlist, video: PlaylistVideo): boolean => {
    return playlist.videos.some((v) => sameVideo(v, video));
  }, []);

  const likedPreview = isSignedIn && dashboardRead?.scope === readScope ? dashboardRead.likedPreview : PREVIEW_LOADING;
  const playlistPreview = isSignedIn && dashboardRead?.scope === readScope ? dashboardRead.playlistPreview : PREVIEW_LOADING;
  // Hide stale counts even on the render before auth/L2 cleanup effect runs.
  const countsReady = Boolean(userId && !authLoading && loaded && loadedUserRef.current === userId && loadedL2Ref.current === l2Code);
  const value = useMemo<UserLibraryContextValue>(() => ({
    loaded,
    isSignedIn,
    collectionCounts: {
      playlists: countsReady && !playlistsError ? (playlistsByL2[l2Code]?.length ?? 0) : null,
      likedVideos: countsReady && !likesError ? (likesByL2[l2Code]?.length ?? 0) : null,
    },
    likesError,
    playlistsError,
    refresh,
    likedPreview,
    playlistPreview,
    getLikedVideos,
    isLiked,
    likeVideo,
    unlikeVideo,
    toggleLike,
    getPlaylists,
    getPlaylist,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addVideoToPlaylist,
    removeVideoFromPlaylist,
    isVideoInPlaylist,
  }), [
    countsReady, likesByL2, playlistsByL2, l2Code,
    loaded,
    isSignedIn,
    likesError,
    playlistsError,
    refresh,
    likedPreview,
    playlistPreview,
    getLikedVideos,
    isLiked,
    likeVideo,
    unlikeVideo,
    toggleLike,
    getPlaylists,
    getPlaylist,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addVideoToPlaylist,
    removeVideoFromPlaylist,
    isVideoInPlaylist,
  ]);

  return (
    <UserLibraryContext.Provider value={value}>
      {children}
    </UserLibraryContext.Provider>
  );
}

export function useUserLibraryContext(): UserLibraryContextValue {
  const ctx = useContext(UserLibraryContext);
  if (!ctx) {
    throw new Error('useUserLibraryContext must be used within <UserLibraryProvider>');
  }
  return ctx;
}
