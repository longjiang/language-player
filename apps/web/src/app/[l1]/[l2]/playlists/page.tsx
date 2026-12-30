'use client';

import { PageHeading } from '@/components/ui/page-heading';
import { PageLoading } from '@/components/ui/page-state';
import { focusRing, interactivePanel } from '@/components/ui/presentation';
import { coverImage } from '@/components/ui/media-preview';

import { useState } from 'react';
import Link from 'next/link';
import {
  Loader2,
  ListVideo,
  Plus,
  Trash2,
  ArrowLeft,
} from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Playlist } from '@langplayer/shared';

export default function PlaylistsPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const {
    loaded,
    isSignedIn,
    getPlaylists,
    createPlaylist,
    deletePlaylist,
  } = useUserLibraryContext();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);

  const playlists = getPlaylists(l2Code);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    const playlist = await createPlaylist(l2Code, trimmed);
    setCreating(false);
    if (playlist) {
      setName('');
      setCreateOpen(false);
    }
  };

  const handleDelete = async (playlist: Playlist) => {
    if (!window.confirm(t('msg.confirm_delete_playlist', { title: playlist.title }))) return;
    setDeletingId(playlist.id);
    await deletePlaylist(l2Code, playlist.id);
    setDeletingId(null);
  };

  return (
    <div className="lp-workspace mx-auto max-w-5 px-4 py-5 sm:py-8">
      <Link
        href={`/${l1.code}/${l2.code}/profile`}
        className={`mb-3 inline-flex items-center gap-1 rounded text-sm text-muted-foreground hover:text-highlight-foreground ${focusRing}`}
      >
        <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden />
        {t('title.profile')}
      </Link>
      <PageHeading
        icon={ListVideo}
        actions={isSignedIn && (
          <Button className="h-auto min-h-10 whitespace-normal" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden className="size-4 shrink-0" />
            {t('action.new_playlist')}
          </Button>
        )}
      >
        {t('title.playlists')}
      </PageHeading>

      {!isSignedIn ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card p-6 text-center sm:p-12">
          <ListVideo className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.not_authenticated')}</p>
          <Link href="/login" className="mt-3 inline-block text-sm font-medium text-highlight-foreground hover:underline">
            {t('action.log_in')}
          </Link>
        </div>
      ) : !loaded ? (
        <PageLoading />
      ) : playlists.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card p-6 text-center sm:p-12">
          <ListVideo className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.no_playlists')}</p>
          <Button className="mt-4 h-auto min-h-10 whitespace-normal" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            {t('action.new_playlist')}
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {playlists.map((playlist) => {
            const first = playlist.videos[0];
            return (
              <div
                key={playlist.id}
                className={`relative min-w-0 ${interactivePanel}`}
              >
                <Link
                  href={`/${l1.code}/${l2.code}/playlists/${playlist.id}`}
                  className={`group/tile block h-full overflow-hidden rounded-2xl ${focusRing}`}
                >
                  <div className="relative aspect-video overflow-hidden bg-muted">
                    {first?.youtube_id ? (
                      <img
                        src={youtubeThumbnail(first.youtube_id)}
                        alt=""
                        className={coverImage}
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <ListVideo className="h-10 w-10 text-muted-foreground/40" />
                      </div>
                    )}
                    <span className="absolute bottom-2.5 end-2.5 rounded-md bg-surface-dark/90 px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                      {t('msg.playlist_video_count', { count: playlist.videos.length })}
                    </span>
                  </div>
                  <div className="p-4 pe-14">
                    <h2 dir="auto" className="line-clamp-2 font-semibold leading-snug [overflow-wrap:anywhere] group-hover/tile:text-highlight-foreground">
                      {playlist.title}
                    </h2>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => handleDelete(playlist)}
                  disabled={deletingId === playlist.id}
                  className={`absolute bottom-1.5 end-1.5 grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50 motion-safe:transition-colors ${focusRing}`}
                  aria-label={t('action.delete_playlist')}
                  title={t('action.delete_playlist')}
                >
                  {deletingId === playlist.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('action.new_playlist')}</DialogTitle>
            <DialogDescription>{t('msg.enter_playlist_name')}</DialogDescription>
          </DialogHeader>
          <Input
            aria-label={t('label.playlist_name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreate();
            }}
            placeholder={t('label.playlist_name')}
            autoFocus
          />
          <DialogFooter showCloseButton>
            <Button onClick={handleCreate} disabled={creating || !name.trim()}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : t('action.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
