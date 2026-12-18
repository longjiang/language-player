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
import type { DashboardWidgetProps } from './widget-types';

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
  const [state, setState] = useState<ChannelState | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const tall = size?.rows === 2;
  const perPage = tall ? 8 : 4;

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
        <WidgetSkeleton variant="strip" columns={4} rows={tall ? 2 : 1} />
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
          itemsPerPage={perPage}
          renderPage={(pageItems) => (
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
  tall,
  href,
}: {
  channel: ChannelRow;
  subscribed: boolean;
  tall: boolean;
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
      className="group/channel flex min-h-0 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 py-1 text-center transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative shrink-0">
        <span
          className={`flex items-center justify-center overflow-hidden rounded-full bg-muted ${
            tall ? 'h-14 w-14' : 'h-12 w-12'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={avatar}
            alt=""
            loading="lazy"
            onError={() => setAvatarFailed(true)}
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
    </Link>
  );
}
