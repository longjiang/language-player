'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Youtube } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useChannelPreferences } from '@/hooks/use-channel-preferences';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';

interface ChannelRow {
  id?: string | number;
  channel_id: string;
  thumbnail?: string | null;
  title?: string | null;
}

interface ChannelState {
  l2: string;
  status: 'loading' | 'ready' | 'error';
  items: ChannelRow[];
}

/** Channels — subscribed first with a checkmark badge, then directory order. */
export function ChannelsWidget({ refreshToken = 0 }: { refreshToken?: number; profileLevel?: number }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const { subscribed, refresh: refreshPreferences } = useChannelPreferences();
  const [state, setState] = useState<ChannelState | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', items: [] },
    );

    fetch(`/api/channels?l2=${encodeURIComponent(l2Code)}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { channels?: ChannelRow[] }) => {
        if (cancelled) return;
        setState({ l2: l2Code, status: 'ready', items: data?.channels ?? [] });
      })
      .catch((err) => {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        setState((prev) =>
          prev?.l2 === l2Code ? { ...prev, status: 'error' } : { l2: l2Code, status: 'error', items: [] },
        );
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [l2Code, refreshToken, retryKey]);

  useEffect(() => {
    if (refreshToken > 0) void refreshPreferences();
  }, [refreshPreferences, refreshToken]);

  const current = state?.l2 === l2Code ? state : null;
  const sortedChannels = useMemo(() => {
    const items = current?.items ?? [];
    const subscribedSet = new Set(subscribed);
    return [
      ...items.filter((channel) => subscribedSet.has(channel.channel_id)),
      ...items.filter((channel) => !subscribedSet.has(channel.channel_id)),
    ];
  }, [current?.items, subscribed]);

  const directoryHref = `/${l1.code}/${l2.code}/channels`;

  return (
    <DashboardWidgetShell
      id="channels"
      title={t('title.channels')}
      titleHref={directoryHref}
      icon={Youtube}
      bodyClassName="px-1.5 pb-1.5"
    >
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" />
      ) : current.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : sortedChannels.length === 0 ? (
        <WidgetMessage
          compact
          icon={Youtube}
          message={t('msg.no_channels_found')}
          action={{ label: t('action.find_channels'), href: directoryHref }}
        />
      ) : (
        <WidgetCarousel
          items={sortedChannels}
          stateKey={`channels:${l2Code}`}
          ariaLabel={t('title.channels')}
          minItemWidth={104}
          maxItemsPerPage={3}
          renderPage={(pageItems) => (
            <div className="flex h-full min-h-0 gap-1.5 p-1">
              {pageItems.map((channel) => (
                <ChannelTile
                  key={channel.channel_id}
                  channel={channel}
                  subscribed={subscribed.includes(channel.channel_id)}
                  href={`/${l1.code}/${l2.code}/channel/${encodeURIComponent(channel.channel_id)}`}
                />
              ))}
            </div>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function ChannelTile({
  channel,
  subscribed,
  href,
}: {
  channel: ChannelRow;
  subscribed: boolean;
  href: string;
}) {
  const t = useT();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const name = channel.title || '—';
  const avatar = avatarFailed
    ? '/img/channel-placeholder.svg'
    : `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channel.channel_id)}`;
  return (
    <Link
      href={href}
      aria-label={subscribed ? `${name} — ${t('title.subscribed')}` : name}
      title={name}
      className="group/tile relative flex min-h-0 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg border border-border/70 bg-muted/30 p-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatar}
        alt=""
        loading="lazy"
        onError={() => setAvatarFailed(true)}
        className="h-9 w-9 shrink-0 rounded-full object-cover"
      />
      <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium leading-snug">
        {name}
      </span>
      {subscribed && (
        <span className="absolute end-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check aria-hidden="true" className="h-3 w-3" />
          <span className="sr-only">{t('title.subscribed')}</span>
        </span>
      )}
    </Link>
  );
}
