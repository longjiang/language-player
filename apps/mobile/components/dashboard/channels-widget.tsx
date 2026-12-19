import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import { Check, Tv } from 'lucide-react-native';
import { apiClient } from '@langplayer/api-client';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useChannelPreferences } from '@/hooks/use-channel-preferences';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { useDashboardPreview } from './use-dashboard-preview';
import { OfflinePreviewMessage, PreviewCue, useRemotePreviewAction } from './preview-state';

interface ChannelRow {
  id?: string | number;
  channel_id: string;
  thumbnail?: string | null;
  savedSubscription?: boolean;
  title?: string | null;
}

function channelThumbnail(id: string) {
  return `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(id)}`;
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
  const offline = useEffectiveOffline();
  const { subscribed, valid: preferencesReady, refresh: refreshPreferences } = useChannelPreferences(!offline);
  const tall = size?.rows === 2;
  const perPage = tall ? 8 : 4;
  const load = useCallback(async () => {
    const data = await apiClient.get<ChannelRow[]>('/channels', { params: { l2: l2Code } });
    if (!Array.isArray(data)) throw new Error('Invalid channel list');
    return data;
  }, [l2Code]);
  const preview = useDashboardPreview({
    feed: `channels:${perPage}`, load, refreshToken,
    prepare: (rows) => rows.length ? null : { items: [], previews: [] },
  });

  useEffect(() => {
    if (refreshToken > 0 && !preview.offline) void refreshPreferences();
  }, [refreshPreferences, refreshToken, preview.offline]);

  const sortedChannels = useMemo(() => {
    if (preview.saved) return preview.items;
    const selected = new Set(subscribed);
    return [...preview.items.filter((row) => selected.has(row.channel_id)), ...preview.items.filter((row) => !selected.has(row.channel_id))];
  }, [preview.items, preview.saved, subscribed]);
  useEffect(() => {
    if (!preview.fresh || offline || !preferencesReady || sortedChannels.length === 0) return;
    const selected = new Set(subscribed);
    const items = sortedChannels.slice(0, perPage).map(({ channel_id, title }) => ({ channel_id, title, savedSubscription: selected.has(channel_id) }));
    preview.remember(items, items.map((row) => ({ id: row.channel_id, url: channelThumbnail(row.channel_id) })));
  }, [offline, perPage, preferencesReady, preview.fresh, preview.remember, sortedChannels, subscribed]);
  const remoteAction = useRemotePreviewAction(preview.offline);

  return (
    <DashboardWidgetShell
      id="channels"
      title={t('title.channels')}
      onTitlePress={() => remoteAction(() => router.push('/(tabs)/(media)/channels' as any))}
      icon={Tv}
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} offline={preview.offline} />
      {preview.loading ? (
        <WidgetSkeleton variant="strip" columns={4} rows={tall ? 2 : 1} />
      ) : preview.offlineEmpty ? <OfflinePreviewMessage /> : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : sortedChannels.length === 0 ? (
        <WidgetMessage
          compact
          icon={Tv}
          message={t('msg.no_channels_found')}
          action={{ label: t('action.find_channels'), onPress: () => remoteAction(() => router.push('/(tabs)/(media)/channels' as any)) }}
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
                  subscribed={preview.saved ? channel.savedSubscription ?? subscribed.includes(channel.channel_id) : subscribed.includes(channel.channel_id)}
                  tall={tall}
                  offline={preview.offline}
                  image={preview.images[channel.channel_id]}
                />
              ))}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function ChannelTile({
  channel,
  subscribed,
  tall, offline, image,
}: {
  channel: ChannelRow;
  subscribed: boolean;
  tall: boolean;
  offline: boolean;
  image?: string;
}) {
  const t = useT();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const remoteAction = useRemotePreviewAction(offline);
  useEffect(() => setAvatarFailed(false), [offline, image]);
  const name = channel.title || '—';
  const avatar = avatarFailed ? null : offline ? image : channelThumbnail(channel.channel_id);
  return (
    <Pressable
      onPress={() =>
        remoteAction(() => router.push(`/(tabs)/(media)/channel/${encodeURIComponent(channel.channel_id)}` as any))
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
          {avatar ? <Image
            source={{ uri: avatar }}
            style={{ width: '100%', height: '100%' }}
            onError={() => setAvatarFailed(true)}
          /> : <Tv size={20} color={ICON_ON_PRIMARY} />}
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
