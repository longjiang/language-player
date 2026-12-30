'use client';

import { useState, useRef } from 'react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { MoreVertical, Bell, BellOff, EyeOff, Eye, ListMusic } from 'lucide-react';
import type { YouTubeVideo } from '@langplayer/shared';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { useChannelPreference } from '@/hooks/use-channel-preference';
import type { ChannelPref } from '@/hooks/use-channel-preference';
import { useLanguage } from '@/providers/language-provider';
import { baseCode } from '@/lib/language-data';
import { useExploreCache } from '@/providers/explore-cache-provider';
import { AddToPlaylistDialog } from './add-to-playlist-dialog';

interface ChannelActionsMenuProps {
  channelId?: string;
  /** When provided, the menu also offers "Add to Playlist" for this video. */
  video?: YouTubeVideo;
}

/** Reusable "..." menu for channel subscribe/not-interested actions.
 *  When a `video` is passed, also offers "Add to Playlist" (Classic's
 *  YouTubeVideoCard actions modal behavior).
 *  Uses a portal to avoid clipping from parent overflow:hidden containers. */
export function ChannelActionsMenu({ channelId, video }: ChannelActionsMenuProps) {
  const t = useT();
  const { l2 } = useLanguage();
  const { clearL2 } = useExploreCache();
  const { pref, savePref } = useChannelPreference(channelId);
  const [open, setOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  const handleSave = (status: ChannelPref) => {
    // Channel prefs change the recommendation feed — drop the cached
    // explore/music lists so the change shows up without a reload.
    clearL2(baseCode(l2.code));
    savePref(status);
    setOpen(false);
  };

  if (!channelId && !video) return null;

  const subscribed = pref === 'subscribed';
  const hidden = pref === 'not_interested';
  const SubscribeIcon = subscribed ? BellOff : Bell;
  const VisibilityIcon = hidden ? Eye : EyeOff;
  const actionClass = 'h-auto min-h-10 w-full justify-start gap-3 whitespace-normal px-3 py-2 text-start focus-visible:-outline-offset-2 [&>svg]:size-4 [&>svg]:shrink-0';

  return (
    <div className="relative z-10 shrink-0">
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={btnRef}
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground data-[state=open]:bg-highlight/60 data-[state=open]:text-highlight-foreground"
            aria-label={t('action.more')}
            title={t('action.more')}
          >
            <MoreVertical aria-hidden className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          collisionPadding={12}
          aria-label={t('action.more')}
          className="max-h-[var(--radix-popover-content-available-height)] w-60 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-border p-1.5"
          onCloseAutoFocus={event => {
            // When handing focus to the dialog, don't steal it back on menu exit.
            if (playlistOpen) event.preventDefault();
          }}
        >
          {channelId && (
            <>
              <Button type="button" variant="ghost" className={actionClass}
                onClick={() => handleSave(subscribed ? 'neutral' : 'subscribed')}>
                <SubscribeIcon aria-hidden />
                {subscribed ? t('action.unsubscribe') : t('action.subscribe')}
              </Button>
              <Button type="button" variant="ghost" className={actionClass}
                onClick={() => handleSave(hidden ? 'neutral' : 'not_interested')}>
                <VisibilityIcon aria-hidden />
                {hidden ? t('action.remove_not_interested') : t('action.not_interested')}
              </Button>
            </>
          )}
          {video && (
            <Button type="button" variant="ghost" className={actionClass}
              onClick={() => { setOpen(false); setPlaylistOpen(true); }}>
              <ListMusic aria-hidden />
              {t('action.add_to_playlist')}
            </Button>
          )}
        </PopoverContent>
      </Popover>
      <AddToPlaylistDialog
        open={playlistOpen}
        onOpenChange={setPlaylistOpen}
        onCloseAutoFocus={event => {
          event.preventDefault();
          btnRef.current?.focus();
        }}
        video={video ?? null}
      />
    </div>
  );
}
