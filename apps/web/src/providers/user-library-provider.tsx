'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSession } from 'next-auth/react';
import { useUserLibrary } from '@langplayer/api-client';
import type { LikedVideo, Playlist, PlaylistVideo } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { baseCode } from '@/lib/language-data';
import { logwarn } from '@/lib/logger';
import { useNetworkOnline } from '@/hooks/use-network-online';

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
 */
export function UserLibraryProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const { l2 } = useLanguage();
  const api = useUserLibrary();
  const online = useNetworkOnline();

  const userId = session?.user?.id ?? null;
  const l2Code = baseCode(l2.code);
  const isSignedIn = status === 'authenticated' && !!userId;
  const owner = isSignedIn ? userId : null;
  const currentOwnerRef = useRef({ owner });
  if (currentOwnerRef.current.owner !== owner) currentOwnerRef.current = { owner };
  const ownerSession = currentOwnerRef.current;
  const ownsResponse = useCallback((expected: typeof ownerSession) => expected.owner !== null &&
    currentOwnerRef.current === expected, []);

  const [likesByL2, setLikesByL2] = useState<Record<string, LikedVideo[]>>({});
  const [playlistsByL2, setPlaylistsByL2] = useState<Record<string, Playlist[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [likesError, setLikesError] = useState<string | null>(null);
  const [playlistsError, setPlaylistsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const loadedL2Ref = useRef<string | null>(null);
  const loadedUserRef = useRef<string | null>(null);

  const refresh = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  // Hydrate on auth/L2 change.
  useEffect(() => {
    if (status === 'loading') return;
    if (!owner) {
      setLikesByL2({});
      setPlaylistsByL2({});
      setLikesError(null);
      setPlaylistsError(null);
      loadedL2Ref.current = null;
      loadedUserRef.current = null;
      setLoaded(true);
      return;
    }

    let cancelled = false;
    if (loadedUserRef.current !== owner) {
      // A different account must never inherit the previous account's likes or
      // playlists while this request is in flight.
      setLikesByL2({});
      setPlaylistsByL2({});
      loadedL2Ref.current = null;
      setLoaded(false);
      loadedUserRef.current = owner;
    }
    // A refresh of the same L2 keeps the previous content visible instead of
    // flashing a skeleton; a new L2/user starts unloaded until its answer lands.
    if (loadedL2Ref.current !== l2Code) setLoaded(false);
    if (!online) return;

    (async () => {
      const [likesResult, playlistsResult] = await Promise.allSettled([
        api.getLikes(),
        api.getPlaylists(l2Code),
      ]);
      if (cancelled || !ownsResponse(ownerSession)) return;

      if (likesResult.status === 'fulfilled') {
        setLikesByL2((prev) => ownsResponse(ownerSession) ? ({
          ...prev,
          [l2Code]: (likesResult.value.likes ?? []).filter(
            (like) => like.l2Code === l2Code || like.l2 === l2Code,
          ),
        }) : prev);
        setLikesError(null);
      } else {
        logwarn('[LP Web] Failed to load liked videos:', likesResult.reason);
        setLikesError(likesResult.reason instanceof Error ? likesResult.reason.message : 'Failed to load liked videos');
      }

      if (playlistsResult.status === 'fulfilled') {
        setPlaylistsByL2((prev) => ownsResponse(ownerSession) ? ({
          ...prev,
          [l2Code]: (playlistsResult.value.playlists ?? []).map(normalizePlaylist),
        }) : prev);
        setPlaylistsError(null);
      } else {
        logwarn('[LP Web] Failed to load playlists:', playlistsResult.reason);
        setPlaylistsError(playlistsResult.reason instanceof Error ? playlistsResult.reason.message : 'Failed to load playlists');
      }

      loadedL2Ref.current = l2Code;
      setLoaded(true);
    })();

    return () => { cancelled = true; };
  }, [api, l2Code, owner, ownerSession, ownsResponse, reloadKey, status, online]);

  // Identity changes render before the cleanup effect runs. Do not expose old
  // data or a misleading loaded flag in that intervening render.
  const ownsLibrary = owner !== null && loadedUserRef.current === owner;
  const loadedForScope = ownsLibrary && loadedL2Ref.current === l2Code && loaded;

  const getLikedVideos = useCallback((code: string): LikedVideo[] => {
    if (!ownsLibrary) return [];
    return [...(likesByL2[code] ?? [])].sort((a, b) =>
      (b.created_on ?? b.createdOn ?? '').localeCompare(a.created_on ?? a.createdOn ?? ''),
    );
  }, [likesByL2, ownsLibrary]);

  const isLiked = useCallback((code: string, video: LikeTarget): boolean => {
    return ownsLibrary && (likesByL2[code] ?? []).some((like) => likeMatchesVideo(like, video));
  }, [likesByL2, ownsLibrary]);

  const likeVideo = useCallback(async (video: LikeTarget): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
    const id = video.id;
    if (id == null || !String(id).trim()) return false;
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return false;
    try {
      await api.likeVideo(numericId, l2Code);
      if (!ownsResponse(ownerSession)) return false;
      setLikesByL2((prev) => {
        if (!ownsResponse(ownerSession)) return prev;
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
      logwarn('[LP Web] Like failed:', err);
      return false;
    }
  }, [api, l2Code, online, ownerSession, ownsLibrary, ownsResponse]);

  const unlikeVideo = useCallback(async (video: LikeTarget): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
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
      return ownsResponse(ownerSession);
    } catch (err) {
      logwarn('[LP Web] Unlike failed:', err);
      setLikesByL2((prev) => ownsResponse(ownerSession) ? { ...prev, [l2Code]: current } : prev);
      return false;
    }
  }, [api, l2Code, likesByL2, online, ownerSession, ownsLibrary, ownsResponse]);

  const toggleLike = useCallback(async (video: LikeTarget): Promise<boolean> => {
    if (isLiked(l2Code, video)) return unlikeVideo(video);
    return likeVideo(video);
  }, [isLiked, l2Code, likeVideo, unlikeVideo]);

  const getPlaylists = useCallback((code: string): Playlist[] => {
    return ownsLibrary ? playlistsByL2[code] ?? [] : [];
  }, [ownsLibrary, playlistsByL2]);

  const getPlaylist = useCallback(async (code: string, playlistId: number | string): Promise<Playlist | null> => {
    if (!ownsLibrary) return null;
    const cached = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (cached) return cached;
    if (!online) return null;
    try {
      const res = await api.getPlaylist(playlistId);
      if (!ownsResponse(ownerSession)) return null;
      const playlist = normalizePlaylist(res.playlist);
      setPlaylistsByL2((prev) => ownsResponse(ownerSession) ? ({
        ...prev,
        [code]: [
          ...(prev[code] ?? []).filter((p) => String(p.id) !== String(playlist.id)),
          playlist,
        ],
      }) : prev);
      return playlist;
    } catch (err) {
      logwarn('[LP Web] Failed to load playlist:', err);
      return null;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse, playlistsByL2]);

  const createPlaylist = useCallback(async (code: string, title: string, videos: PlaylistVideo[] = []): Promise<Playlist | null> => {
    if (!ownsLibrary || !online) return null;
    try {
      const res = await api.createPlaylist(title, code, videos);
      if (!ownsResponse(ownerSession)) return null;
      const playlist: Playlist = { id: res.id, title, l2: code, videos };
      setPlaylistsByL2((prev) => ownsResponse(ownerSession) ? { ...prev, [code]: [...(prev[code] ?? []), playlist] } : prev);
      return playlist;
    } catch (err) {
      logwarn('[LP Web] Failed to create playlist:', err);
      return null;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse]);

  const updatePlaylistState = useCallback((code: string, playlist: Playlist) => {
    setPlaylistsByL2((prev) => ownsResponse(ownerSession) ? ({
      ...prev,
      [code]: (prev[code] ?? []).map((p) =>
        String(p.id) === String(playlist.id) ? playlist : p,
      ),
    }) : prev);
  }, [ownerSession, ownsResponse]);

  const renamePlaylist = useCallback(async (code: string, playlistId: number | string, title: string): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    try {
      await api.updatePlaylist(playlistId, { title });
      if (!ownsResponse(ownerSession)) return false;
      updatePlaylistState(code, { ...playlist, title });
      return true;
    } catch (err) {
      logwarn('[LP Web] Failed to rename playlist:', err);
      return false;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse, playlistsByL2, updatePlaylistState]);

  const deletePlaylist = useCallback(async (code: string, playlistId: number | string): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
    try {
      await api.deletePlaylist(playlistId);
      if (!ownsResponse(ownerSession)) return false;
      setPlaylistsByL2((prev) => ownsResponse(ownerSession) ? ({
        ...prev,
        [code]: (prev[code] ?? []).filter((p) => String(p.id) !== String(playlistId)),
      }) : prev);
      return true;
    } catch (err) {
      logwarn('[LP Web] Failed to delete playlist:', err);
      return false;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse]);

  const addVideoToPlaylist = useCallback(async (code: string, playlistId: number | string, video: PlaylistVideo): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    if (playlist.videos.some((v) => sameVideo(v, video))) return true;
    try {
      const videos = [...playlist.videos, video];
      await api.updatePlaylist(playlistId, { videos });
      if (!ownsResponse(ownerSession)) return false;
      updatePlaylistState(code, { ...playlist, videos });
      return true;
    } catch (err) {
      logwarn('[LP Web] Failed to add video to playlist:', err);
      return false;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse, playlistsByL2, updatePlaylistState]);

  const removeVideoFromPlaylist = useCallback(async (code: string, playlistId: number | string, video: PlaylistVideo): Promise<boolean> => {
    if (!ownsLibrary || !online) return false;
    const playlist = (playlistsByL2[code] ?? []).find((p) => String(p.id) === String(playlistId));
    if (!playlist) return false;
    const videos = playlist.videos.filter((v) => !sameVideo(v, video));
    if (videos.length === playlist.videos.length) return true;
    try {
      await api.updatePlaylist(playlistId, { videos });
      if (!ownsResponse(ownerSession)) return false;
      updatePlaylistState(code, { ...playlist, videos });
      return true;
    } catch (err) {
      logwarn('[LP Web] Failed to remove video from playlist:', err);
      return false;
    }
  }, [api, online, ownerSession, ownsLibrary, ownsResponse, playlistsByL2, updatePlaylistState]);

  const isVideoInPlaylist = useCallback((playlist: Playlist, video: PlaylistVideo): boolean => {
    return playlist.videos.some((v) => sameVideo(v, video));
  }, []);

  const value = useMemo<UserLibraryContextValue>(() => ({
    loaded: loadedForScope || status === 'unauthenticated',
    isSignedIn,
    collectionCounts: {
      playlists: loadedForScope && !playlistsError ? (playlistsByL2[l2Code]?.length ?? 0) : null,
      likedVideos: loadedForScope && !likesError ? (likesByL2[l2Code]?.length ?? 0) : null,
    },
    likesError: loadedForScope ? likesError : null,
    playlistsError: loadedForScope ? playlistsError : null,
    refresh,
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
    loadedForScope,
    likesByL2, playlistsByL2, l2Code,
    status,
    isSignedIn,
    likesError,
    playlistsError,
    refresh,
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
