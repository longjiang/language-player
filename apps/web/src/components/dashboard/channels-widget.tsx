'use client';

import { useCallback, useEffect } from 'react';
import { Check, Youtube } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useChannelPreferences } from '@/hooks/use-channel-preferences';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import {
  DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink, DashboardSavedPreview,
  useDashboardRemoteFeed,
} from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface ChannelRow {
  id?: string | number;
  channel_id: string;
  thumbnail?: string | null;
  title?: string | null;
}

/**
 * Channels — subscribed first with a checkmark badge, then directory order.
 * Four avatar-over-name channels per slide (eight in the 2×2 variant), with no
 * card border or background around each channel (SPEC-146 follow-up).
 */
export function ChannelsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const { subscribed, refresh: refreshPreferences } = useChannelPreferences();
  const tall = size?.rows === 2;
  const perPage = tall ? 8 : 4;
  const load = useCallback(async (signal: AbortSignal): Promise<ChannelRow[]> => {
    const res = await fetch(`/api/channels?l2=${encodeURIComponent(l2Code)}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { channels?: ChannelRow[] };
    return (data?.channels ?? []).map(channel => ({
      channel_id: channel.channel_id, title: channel.title,
    }));
  }, [l2Code]);
  const sort = (items: ChannelRow[]) => {
    const subscribedSet = new Set(subscribed);
    return [
      ...items.filter(channel => subscribedSet.has(channel.channel_id)),
      ...items.filter(channel => !subscribedSet.has(channel.channel_id)),
    ];
  };
  const preview = useDashboardRemoteFeed({
    widget: 'channels', feed: JSON.stringify([l1.code, l2.code]), load,
    limit: perPage, refreshToken, project: sort,
  });

  useEffect(() => {
    if (preview.online && refreshToken > 0) void refreshPreferences();
  }, [refreshPreferences, refreshToken, preview.online]);

  const sortedChannels = preview.savedCue ? preview.items : sort(preview.items);

  const directoryHref = `/${l1.code}/${l2.code}/channels`;

  return (
    <DashboardWidgetShell
      id="channels"
      title={t('title.channels')}
      titleHref={preview.online ? directoryHref : undefined}
      icon={Youtube}
      bodyClassName="px-1.5 pb-1.5"
    >
      {preview.loading ? (
        <WidgetSkeleton variant="strip" columns={4} rows={tall ? 2 : 1} />
      ) : preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : sortedChannels.length === 0 ? (
        <WidgetMessage
          compact
          icon={Youtube}
          message={t('msg.no_channels_found')}
          action={preview.online ? { label: t('action.find_channels'), href: directoryHref } : undefined}
        />
      ) : (
        <WidgetCarousel
          items={sortedChannels}
          stateKey={`channels:${l2Code}`}
          ariaLabel={t('title.channels')}
          itemsPerPage={perPage}
          renderPage={(pageItems, pageIndex) => (
            <div
              className={`grid h-full min-h-0 grid-cols-4 gap-x-1 gap-y-1 p-1 ${
                tall ? 'grid-rows-2' : 'grid-rows-1'
              }`}
            >
              {pageItems.map((channel) => (
                <ChannelTile
                  key={channel.channel_id}
                  channel={channel}
                  subscribed={subscribed.includes(channel.channel_id)}
                  tall={tall}
                  online={preview.online}
                  persist={pageIndex === 0}
                  preferSaved={preview.savedCue}
                  href={`/${l1.code}/${l2.code}/channel/${encodeURIComponent(channel.channel_id)}`}
                />
              ))}
            </div>
          )}
        />
      )}
      <DashboardSavedPreview show={preview.savedCue} />
    </DashboardWidgetShell>
  );
}

function ChannelTile({
  channel,
  subscribed,
  tall,
  href, online, persist, preferSaved,
}: {
  channel: ChannelRow;
  subscribed: boolean;
  tall: boolean;
  href: string;
  online: boolean;
  persist: boolean;
  preferSaved: boolean;
}) {
  const t = useT();
  const name = channel.title || '—';
  const avatar = `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channel.channel_id)}`;
  return (
    <DashboardRemoteLink
      enabled={online}
      href={href}
      label={subscribed ? `${name} — ${t('title.subscribed')}` : name}
      title={name}
      className="group/channel flex min-h-0 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 py-1 text-center motion-safe:transition-colors motion-safe:ease-out hover:text-highlight-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
    >
      <span className="relative shrink-0">
        <span
          className={`flex items-center justify-center overflow-hidden rounded-full bg-muted ${
            tall ? 'h-14 w-14' : 'h-12 w-12'
          }`}
        >
          <DashboardPreviewImage
            id={`channel:${channel.channel_id}`}
            src={avatar}
            persist={persist}
            preferSaved={preferSaved}
            fallbackSrc="/img/channel-placeholder.svg"
            className="h-full w-full object-cover"
          />
        </span>
        {subscribed && (
          <span className="absolute -end-0.5 -bottom-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-full border border-card bg-primary text-primary-foreground">
            <Check aria-hidden="true" className="h-2.5 w-2.5" />
            <span className="sr-only">{t('title.subscribed')}</span>
          </span>
        )}
      </span>
      <span className="line-clamp-2 h-[2.75em] max-w-full break-words text-xs font-medium leading-snug">
        {name}
      </span>
    </DashboardRemoteLink>
  );
}
