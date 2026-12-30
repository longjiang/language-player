'use client';

import { useState } from 'react';
import { useSession, signOut } from 'next-auth/react';
import Link from 'next/link';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@langplayer/utils';
import { useUserLibraryCounts } from '@langplayer/api-client';
import {
  User,
  LogOut,
  Settings,
  Info,
  LifeBuoy,
  LogIn,
  History,
  ListVideo,
  Heart,
  Bookmark,
  Youtube,
} from 'lucide-react';
import { clearUserData } from '@/lib/user-data-wipe';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { AboutDialog } from '@/components/about/about-dialog';
import { SettingsDialog } from '@/components/settings/settings-dialog';

type CollectionCounts = { playlists: number | null; likedVideos: number | null; savedWords: number | null; };

interface UserMenuProps {
  l1Code?: string;
  l2Code?: string;
  collectionCounts?: CollectionCounts;
  onOpen?: () => void;
}

export function UserMenu({ l1Code = 'en', l2Code = 'zh', collectionCounts, onOpen }: UserMenuProps = {}) {
  const { data: session, status } = useSession();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { counts: remoteCounts, refresh: refreshCounts } = useUserLibraryCounts({
    ownerId: status === 'authenticated' ? session?.user?.id ?? null : null,
    l2: baseCode(l2Code), enabled: Boolean(collectionCounts),
  });
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) { onOpen?.(); refreshCounts(); }
  };
  const close = () => setOpen(false);
  const countLabel = (count: number | null | undefined) => typeof count === 'number' && Number.isFinite(count) && count > 0 ? (
    <span className="ms-auto shrink-0 tabular-nums text-xs text-muted-foreground">{count.toLocaleString(l1Code)}</span>
  ) : null;

  if (status === 'loading') {
    return <div className="h-8 w-8 motion-safe:animate-pulse rounded-full bg-muted" />;
  }

  if (!session?.user) {
    return (
      <>
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground motion-safe:transition-colors hover:bg-highlight/60 hover:text-highlight-foreground focus-visible:outline-highlight-foreground" aria-label={t('action.log_in')}>
            <User className="h-4 w-4" />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" sideOffset={8} className="max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto p-1.5">
            <Link
              href="/login"
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium motion-safe:transition-colors hover:bg-muted"
            >
              <LogIn className="h-4 w-4" /> {t('action.log_in')}
            </Link>
            <Link
              href={`/support?l1=${encodeURIComponent(l1Code)}`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <LifeBuoy className="h-4 w-4" /> {t('title.support')}
            </Link>
            <Link
              href={`/${l1Code}/${l2Code}/watch-history`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <History className="h-4 w-4" /> {t('title.watch_history')}
            </Link>
            <Link
              href={`/${l1Code}/${l2Code}/playlists`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <ListVideo className="h-4 w-4" /> {t('title.playlists')}
            </Link>
            <Link
              href={`/${l1Code}/${l2Code}/liked-videos`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <Heart className="h-4 w-4" /> {t('title.liked_videos')}
            </Link>
            <Link
              href={`/${l1Code}/${l2Code}/my-channels`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <Youtube className="h-4 w-4" /> {t('title.my_channels')}
            </Link>
            <Link
              href={`/${l1Code}/${l2Code}/saved-words`}
              onClick={close}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <Bookmark className="h-4 w-4" /> {t('title.saved_words')}
            </Link>
            <button
              type="button"
              onClick={() => { close(); setAboutOpen(true); }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
            >
              <Info className="h-4 w-4" /> {t('title.about')}
            </button>
          </PopoverContent>
        </Popover>
        <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      </>
    );
  }

  return (
    <>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger aria-label={t('title.account')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-highlight/60 text-sm font-semibold text-highlight-foreground ring-1 ring-inset ring-highlight-foreground/20 hover:bg-highlight focus-visible:outline-highlight-foreground motion-safe:transition-colors">
          {session.user.name?.charAt(0)?.toUpperCase() ?? session.user.email?.charAt(0)?.toUpperCase() ?? '?'}
        </PopoverTrigger>
        <PopoverContent side="bottom" align="end" sideOffset={8} className="max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto p-1.5">
          <Link
            href={`/${l1Code}/${l2Code}/profile`}
            onClick={close}
            className="block border-b border-border px-3 py-2 hover:bg-muted motion-safe:transition-colors"
          >
            <p className="text-sm font-medium truncate">{session.user.name ?? session.user.email}</p>
            <p className="text-xs text-muted-foreground truncate">{session.user.email}</p>
          </Link>
          <button
            type="button"
            onClick={() => { close(); setSettingsOpen(true); }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <Settings className="h-4 w-4" /> {t('title.settings')}
          </button>
          <Link
            href={`/${l1Code}/${l2Code}/watch-history`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <History className="h-4 w-4" /> {t('title.watch_history')} {countLabel(remoteCounts.watchHistory)}
          </Link>
          <Link
            href={`/${l1Code}/${l2Code}/playlists`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <ListVideo className="h-4 w-4" /> {t('title.playlists')} {countLabel(collectionCounts?.playlists)}
          </Link>
          <Link
            href={`/${l1Code}/${l2Code}/liked-videos`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <Heart className="h-4 w-4" /> {t('title.liked_videos')} {countLabel(collectionCounts?.likedVideos)}
          </Link>
          <Link
            href={`/${l1Code}/${l2Code}/my-channels`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <Youtube className="h-4 w-4" /> {t('title.my_channels')} {countLabel(remoteCounts.myChannels)}
          </Link>
          <Link
            href={`/${l1Code}/${l2Code}/saved-words`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <Bookmark className="h-4 w-4" /> {t('title.saved_words')} {countLabel(collectionCounts?.savedWords)}
          </Link>
          <Link
            href={`/support?l1=${encodeURIComponent(l1Code)}`}
            onClick={close}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <LifeBuoy className="h-4 w-4" /> {t('title.support')}
          </Link>
          <button
            type="button"
            onClick={() => { close(); setAboutOpen(true); }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm motion-safe:transition-colors hover:bg-muted"
          >
            <Info className="h-4 w-4" /> {t('title.about')}
          </button>
          <button
            onClick={() => { close(); clearUserData(); signOut({ callbackUrl: '/' }); }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-destructive motion-safe:transition-colors hover:bg-destructive/10"
          >
            <LogOut className="h-4 w-4" /> {t('action.log_out')}
          </button>
        </PopoverContent>
      </Popover>
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      {/* Settings is a modal (ADR-0042) — opened in place, no navigation. */}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}
