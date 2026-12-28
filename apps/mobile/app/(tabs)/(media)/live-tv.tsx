import { useStudySurface,studyMediaSample } from '@/lib/study-time';
import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, FlatList, ActivityIndicator, Image } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import { useLocalSearchParams } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { ICON_DESTRUCTIVE, ICON_MUTED, ICON_SUCCESS, ICON_WARNING } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { PYTHON_API_URL } from '@/lib/api-url';
import { readLiveTvLastChannel, writeLiveTvLastChannel } from '@/lib/live-tv-storage';
import { LiveTVPlayer } from '@/components/video/LiveTVPlayer';
import { Wifi, WifiOff, Monitor, ChevronDown } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LiveTVChannel } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';

/** Resolve country code to localized name using Intl.DisplayNames. */
function countryName(code: string, locale: string): string {
  try {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    return names.of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}

/** Dropdown picker — native UIMenu on iOS, PopupMenu on Android. */
function DropdownPicker<T extends string>({
  value,
  options,
  getLabel,
  onChange,
}: {
  value: T;
  options: T[];
  getLabel: (opt: T) => string;
  onChange: (opt: T) => void;
}) {
  // Native menu actions; `state: 'on'` shows a checkmark on the selected option.
  const actions = options.map((opt) => ({
    id: opt,
    title: getLabel(opt),
    state: (opt === value ? 'on' : 'off') as 'on' | 'off',
  }));

  return (
    <MenuView
      onPressAction={({ nativeEvent }) => onChange(nativeEvent.event as T)}
      actions={actions}
    >
      <Pressable className="h-9 flex-row items-center gap-1 rounded-md border border-border bg-background px-3">
        <Text className="text-xs text-foreground flex-1" numberOfLines={1}>
          {getLabel(value)}
        </Text>
        <ChevronDown size={14} color={ICON_MUTED} />
      </Pressable>
    </MenuView>
  );
}

export default function LiveTvScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { isLg, isXl } = useResponsive();
  const insets = useSafeAreaInsets();
  const [channels, setChannels] = useState<LiveTVChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<LiveTVChannel | null>(null);
  // SPEC-146: `?tvgID=<id>` from the dashboard widget opens that exact channel;
  // with no param, resume the device-local last watched channel for this L2.
  const { tvgID } = useLocalSearchParams<{ tvgID?: string }>();
  const [category, setCategory] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [logoErrors, setLogoErrors] = useState<Set<number>>(new Set());
  const [playerError, setPlayerError] = useState<string | null>(null);
  const studyToken=useStudySurface('video',l2Lang.code,!!selectedChannel&&!loading);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      let remembered: number | null = null;
      try { remembered = await readLiveTvLastChannel(l2Lang.code); } catch { remembered = null; }
      return fetch(`${PYTHON_API_URL}/live-tv/channels?l2=${l2Lang.code}&sort=latency&limit=200`)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          const list: LiveTVChannel[] = data.channels || [];
          setChannels(list);
          setError(null);
          // An explicit ?tvgID wins; then the remembered channel; then the
          // first alive channel (the page's existing default). Never override a
          // selection the learner already made in this visit.
          setSelectedChannel((prev) => {
            if (prev) return prev;
            if (tvgID) {
              const found = list.find((c) => String(c.id) === String(tvgID));
              if (found) return found;
            }
            if (remembered != null) {
              const found = list.find((c) => c.id === remembered);
              if (found) return found;
            }
            return list.find((c) => c.alive === 1) ?? list[0] ?? null;
          });
        })
        .catch(() => { if (!cancelled) setError('msg.no_videos_found'); })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    void load();
    return () => { cancelled = true; };
  }, [l2Lang.code, tvgID]);

  // Local-only last-channel memory, shared with the dashboard Live TV widget
  // (never in SettingsV2 / never synced).
  useEffect(() => {
    if (!selectedChannel) return;
    void writeLiveTvLastChannel(l2Lang.code, selectedChannel.id);
  }, [selectedChannel, l2Lang.code]);

  // Derived data
  const categories = useMemo(
    () => [...new Set(channels.map((c) => c.category).filter(Boolean))].sort(),
    [channels]
  );
  const countries = useMemo(() => {
    const set = new Set<string>();
    channels.forEach((c) => c.countries?.split(',').forEach((co) => set.add(co.trim())));
    return [...set].filter(Boolean).sort();
  }, [channels]);

  const filtered = useMemo(() => {
    let list = channels;
    if (category) list = list.filter((c) => c.category === category);
    if (country) list = list.filter((c) => c.countries?.includes(country));
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q));
    }
    return list;
  }, [channels, category, country, search]);

  const asideWidth = isXl ? 384 : 320;

  const channelStatus = (channel: LiveTVChannel) => {
    const latency = channel.latency_ms;
    const signalColor = channel.alive === 0 ? ICON_DESTRUCTIVE
      : channel.alive === null || latency === null ? ICON_MUTED
      : latency < 300 ? ICON_SUCCESS : ICON_WARNING;
    const Signal = channel.alive === 0 ? WifiOff : Wifi;
    const status = channel.alive === 0 ? t('label.offline')
      : channel.alive === null ? '—'
      : latency === null ? null
      : latency < 1000 ? `${latency}ms` : `${(latency / 1000).toFixed(1)}s`;
    return (
      <View className="shrink-0 flex-row items-center gap-1">
        <Signal size={14} color={signalColor} />
        {status !== null && (
          <Text className={`text-[10px] tabular-nums ${channel.alive === 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
            {status}
          </Text>
        )}
      </View>
    );
  };

  const filters = (
    <View className="mb-3 gap-2">
      <View className="flex-row gap-2">
        <View className="min-w-0 flex-1">
          <DropdownPicker
            value={country ?? '__all__'}
            options={['__all__', ...countries]}
            getLabel={(co) => co === '__all__' ? t('title.all_countries') : countryName(co, l1Lang?.code ?? 'en')}
            onChange={(co) => setCountry(co === '__all__' ? null : co)}
          />
        </View>
        <View className="min-w-0 flex-1">
          <DropdownPicker
            value={category ?? '__all__'}
            options={['__all__', ...categories]}
            getLabel={(cat) => cat === '__all__' ? t('title.all_categories') : cat}
            onChange={(cat) => setCategory(cat === '__all__' ? null : cat)}
          />
        </View>
      </View>
      <SearchBar value={search} onChangeText={setSearch} placeholder={t('action.search')} />
      <Text className="text-xs text-muted-foreground">{filtered.length} {t('msg.channels')}</Text>
    </View>
  );

  const player = (
    <View className="min-w-0">
      {selectedChannel && (
        <>
          <LiveTVPlayer channel={selectedChannel} onError={setPlayerError} onStudySample={(position,playing)=>studyMediaSample(studyToken,position,playing)} />
          <View className="mt-2 flex-row items-center gap-2">
            <Text className="shrink text-sm font-medium text-foreground" numberOfLines={1}>{selectedChannel.name}</Text>
            {channelStatus(selectedChannel)}
          </View>
        </>
      )}
      {playerError && (
        <View className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2">
          <Text className="text-xs text-destructive">{playerError}</Text>
        </View>
      )}
    </View>
  );

  const channelList = (header?: React.ReactElement) => (
    <FlatList
      testID="live-tv-channel-list"
      style={{ flex: 1, minHeight: 0 }}
      contentContainerStyle={{ paddingBottom: 16 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListEmptyComponent={(
        <Text className="py-8 text-center text-sm text-muted-foreground">{t('msg.no_results')}</Text>
      )}
      ItemSeparatorComponent={ChannelSeparator}
      data={filtered}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item, index }) => {
        const selected = selectedChannel?.id === item.id;
        return (
          <Pressable
            testID={index === filtered.length - 1 ? 'live-tv-last-channel' : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => { setSelectedChannel(item); setPlayerError(null); }}
            className={`flex-row items-center gap-3 rounded-lg px-3 py-2 ${selected ? 'bg-primary/10' : 'active:bg-muted/50'}`}
          >
            <View className={`h-7 w-9 shrink-0 items-center justify-center overflow-hidden rounded ${!item.logo || logoErrors.has(item.id) ? 'bg-muted' : ''}`}>
              {item.logo && !logoErrors.has(item.id) ? (
                <Image
                  source={{ uri: item.logo }}
                  className="h-full w-full"
                  resizeMode="contain"
                  onError={() => setLogoErrors((prev) => prev.has(item.id) ? prev : new Set(prev).add(item.id))}
                />
              ) : <Monitor size={16} color={ICON_MUTED} />}
            </View>
            <View className="min-w-0 flex-1">
              <Text className={`text-xs leading-tight ${selected ? 'font-medium text-primary' : 'text-foreground'}`} numberOfLines={1}>
                {item.name}
              </Text>
              {!!item.category && (
                <Text className="text-[10px] text-muted-foreground" numberOfLines={1}>{item.category}</Text>
              )}
            </View>
            {channelStatus(item)}
          </Pressable>
        );
      }}
    />
  );

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" className="text-primary" />
      </View>
    );
  }

  if (error && channels.length === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="text-base text-muted-foreground">{t(error as any)}</Text>
      </View>
    );
  }

  return (
    <PageContainer maxWidth="7xl" testID="live-tv-screen">
      <OfflineFeatureNotice />
      <View className="min-h-0 flex-1 px-4 pt-6">
        <Text className="mb-4 text-2xl font-bold text-foreground">
          {t('title.live_tv')} — {t(`lang.${l2Lang.code}`)}
        </Text>
        {isLg ? (
          <View className="min-h-0 flex-1 flex-row gap-6">
            <View className="min-w-0 flex-1">{player}</View>
            <View className="min-h-0 shrink-0" style={{ width: asideWidth }}>
              {filters}
              {channelList()}
            </View>
          </View>
        ) : channelList(
          <>
            {player}
            <View className="mt-6">{filters}</View>
          </>,
        )}
      </View>
    </PageContainer>
  );
}

function ChannelSeparator() {
  return <View className="h-1" />;
}
