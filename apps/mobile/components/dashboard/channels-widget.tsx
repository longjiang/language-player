import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import { Check, Tv } from 'lucide-react-native';
import { apiClient } from '@langplayer/api-client';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useChannelPreferences } from '@/hooks/use-channel-preferences';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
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
 * card border/background around each channel (SPEC-146 follow-up). The check is
 * outside the clipped avatar circle; avatar tops line up across a row.
 */
export function ChannelsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const { subscribed, refresh: refreshPreferences } = useChannelPreferences();
  const [state, setState] = useState<ChannelState | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const tall = size?.rows === 2;
  const perPage = tall ? 8 : 4;

  useEffect(() => {
    let cancelled = false;
    const seq = ++channelsRequestSeq;
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', items: [] },
    );
    apiClient
      .get<ChannelRow[]>('/channels', { params: { l2: l2Code } })
      .then((data) => {
        if (cancelled || seq !== channelsRequestSeq) return;
        setState({ l2: l2Code, status: 'ready', items: Array.isArray(data) ? data : [] });
      })
      .catch(() => {
        if (cancelled || seq !== channelsRequestSeq) return;
        setState((prev) =>
          prev?.l2 === l2Code ? { ...prev, status: 'error' } : { l2: l2Code, status: 'error', items: [] },
        );
      });
    return () => { cancelled = true; };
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

  return (
    <DashboardWidgetShell
      id="channels"
      title={t('title.channels')}
      onTitlePress={() => router.push('/(tabs)/(media)/channels' as any)}
      icon={Tv}
      bodyClassName="px-1.5 pb-1.5"
    >
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" columns={4} rows={tall ? 2 : 1} />
      ) : current.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : sortedChannels.length === 0 ? (
        <WidgetMessage
          compact
          icon={Tv}
          message={t('msg.no_channels_found')}
          action={{ label: t('action.find_channels'), onPress: () => router.push('/(tabs)/(media)/channels' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={sortedChannels}
          stateKey={`channels:${l2Code}`}
          ariaLabel={t('title.channels')}
          itemsPerPage={perPage}
          renderPage={(pageItems) => (
            <View className="h-full w-full flex-row flex-wrap p-1">
              {pageItems.map((channel) => (
                <ChannelTile
                  key={channel.channel_id}
                  channel={channel}
                  subscribed={subscribed.includes(channel.channel_id)}
                  tall={tall}
                />
              ))}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

let channelsRequestSeq = 0;

function ChannelTile({
  channel,
  subscribed,
  tall,
}: {
  channel: ChannelRow;
  subscribed: boolean;
  tall: boolean;
}) {
  const t = useT();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const name = channel.title || '—';
  const avatar = avatarFailed
    ? 'https://www.youtube.com/favicon.ico'
    : `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channel.channel_id)}`;
  return (
    <Pressable
      onPress={() =>
        router.push(`/(tabs)/(media)/channel/${encodeURIComponent(channel.channel_id)}` as any)
      }
      accessibilityRole="link"
      accessibilityLabel={subscribed ? `${name} — ${t('title.subscribed')}` : name}
      style={{ width: '25%' }}
      className={`min-h-0 items-center justify-center rounded-md px-1 py-1 ${tall ? 'h-1/2' : 'h-full'}`}
    >
      <View className="relative shrink-0">
        <View
          className={`items-center justify-center overflow-hidden rounded-full bg-muted ${tall ? 'h-14 w-14' : 'h-12 w-12'}`}
        >
          <Image
            source={{ uri: avatar }}
            style={{ width: '100%', height: '100%' }}
            onError={() => setAvatarFailed(true)}
          />
        </View>
        {subscribed && (
          // Outside the clipped avatar circle so the whole check is visible.
          <View
            accessibilityLabel={t('title.subscribed')}
            className="absolute -bottom-1 -right-1 z-10 h-4 w-4 items-center justify-center rounded-full border border-card bg-primary"
          >
            <Check size={10} color={ICON_ON_PRIMARY} />
          </View>
        )}
      </View>
      <Text className="mt-1 h-8 max-w-full text-center text-[11px] font-medium leading-[16px] text-foreground" numberOfLines={2}>
        {name}
      </Text>
    </Pressable>
  );
}
