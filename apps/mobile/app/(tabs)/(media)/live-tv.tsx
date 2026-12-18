import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, FlatList, ActivityIndicator, Image } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { Button } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { useLocalSearchParams } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { PYTHON_API_URL } from '@/lib/api-url';
import { readLiveTvLastChannel, writeLiveTvLastChannel } from '@/lib/live-tv-storage';
import { LiveTVPlayer } from '@/components/video/LiveTVPlayer';
import { Wifi, WifiHigh, WifiLow, Tv, SlidersHorizontal, ChevronDown } from 'lucide-react-native';
import type { LiveTVChannel } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';

type SortKey = 'latency' | 'name' | 'random';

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
      <Pressable className="flex-row items-center gap-1 rounded-lg border border-border bg-card px-3 py-2">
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
  const { width, isLg, isXl } = useResponsive();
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
  const [sortBy, setSortBy] = useState<SortKey>('latency');
  const [showFilters, setShowFilters] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      let remembered: number | null = null;
      try { remembered = await readLiveTvLastChannel(l2Lang.code); } catch { remembered = null; }
      return fetch(`${PYTHON_API_URL}/live-tv/channels?l2=${l2Lang.code}&sort=${sortBy}&limit=200`)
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
  }, [l2Lang.code, sortBy, tvgID]);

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

  // Signal strength helper
  const getSignalIcon = (ch: LiveTVChannel) => {
    if (!ch.alive) return <WifiLow size={14} className="text-muted-foreground" />;
    const ms = ch.latency_ms ?? 9999;
    if (ms < 300) return <WifiHigh size={14} className="text-green-500" />;
    if (ms < 1000) return <Wifi size={14} className="text-yellow-500" />;
    return <WifiLow size={14} className="text-orange-500" />;
  };

  const getLatencyText = (ch: LiveTVChannel) => {
    if (!ch.alive) return '';
    const ms = ch.latency_ms ?? 0;
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const contentWidth = Math.min(width, 1280);
  const asideWidth = isXl ? 384 : 320;
  // The row carries px-4 (32pt total); the lg row also has a 24pt gap before the aside.
  const playerWidth = isLg ? contentWidth - 32 - asideWidth - 24 : contentWidth - 32;

  const channelListPanel = (
    <>
      {/* Search & filter bar */}
      <View className="flex-row items-center gap-2 border-b border-border px-3 py-2">
        <View className="flex-1">
          <SearchBar
            value={search}
            onChangeText={setSearch}
            placeholder={t('action.search')}
          />
        </View>
        <Button
          onPress={() => setShowFilters(!showFilters)}
          variant={showFilters ? 'default' : 'outline'}
          size="icon"
        >
          <SlidersHorizontal size={16} color={showFilters ? ICON_ON_PRIMARY : ICON_MUTED} />
        </Button>
      </View>

      {/* Filter dropdowns — Countries + Categories side by side */}
      {showFilters && (
        <View className="flex-row gap-2 border-b border-border px-4 py-3">
          <View className="flex-1">
            <DropdownPicker
              value={country ?? '__all__'}
              options={['__all__' as any, ...countries]}
              getLabel={(co) =>
                co === '__all__'
                  ? t('title.all_countries')
                  : countryName(co, l1Lang?.code ?? 'en')
              }
              onChange={(co) => setCountry(co === '__all__' ? null : co)}
            />
          </View>
          <View className="flex-1">
            <DropdownPicker
              value={category ?? '__all__'}
              options={['__all__' as any, ...categories]}
              getLabel={(cat) =>
                cat === '__all__' ? t('title.all_categories') : cat
              }
              onChange={(cat) => setCategory(cat === '__all__' ? null : cat)}
            />
          </View>
        </View>
      )}

      {/* Channel count */}
      <View className="flex-row items-center justify-between px-4 py-2">
        <Text className="text-xs text-muted-foreground">
          {filtered.length} {t('msg.channels')}
        </Text>
      </View>

      {/* Channel list */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => { setSelectedChannel(item); setPlayerError(null); }}
            className={`flex-row items-center gap-3 border-b border-border px-4 py-2.5 ${selectedChannel?.id === item.id ? 'bg-primary/10' : ''}`}
          >
            {/* Logo */}
            <View className="h-10 w-14 items-center justify-center overflow-hidden rounded bg-muted">
              {item.logo ? (
                <Image source={{ uri: item.logo }} className="h-full w-full" resizeMode="contain" />
              ) : (
                <Tv size={18} color={ICON_MUTED} />
              )}
            </View>
            {/* Info */}
            <View className="flex-1">
              <Text className="text-xs font-medium text-foreground" numberOfLines={1}>
                {item.name}
              </Text>
              <View className="flex-row items-center gap-2">
                <Text className="text-[10px] text-muted-foreground">{item.category}</Text>
                {item.countries ? (
                  <Text className="text-xs text-muted-foreground">
                    · {item.countries.split(',').map((c) => countryName(c.trim(), l1Lang?.code ?? 'en')).join(', ')}
                  </Text>
                ) : null}
              </View>
            </View>
            {/* Signal */}
            <View className="items-end">
              <View className="flex-row items-center gap-1">
                {getSignalIcon(item)}
                {getLatencyText(item) ? (
                  <Text className="text-[10px] text-muted-foreground">{getLatencyText(item)}</Text>
                ) : null}
              </View>
              {!item.alive && (
                <Text className="text-[10px] text-muted-foreground">{t('label.offline')}</Text>
              )}
            </View>
          </Pressable>
        )}
      />
    </>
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
    <PageContainer maxWidth="7xl">
      <Text className="px-4 py-5 mb-4 text-2xl font-bold text-foreground">{t('title.live_tv')}</Text>
      <OfflineFeatureNotice />
      <View className={isLg ? 'flex-row gap-6 px-4' : 'px-4'}>
        {/* Player section */}
        <View className={isLg ? 'min-w-0 flex-1' : ''}>
          {selectedChannel && (
            <LiveTVPlayer
              channel={selectedChannel}
              onError={(msg) => setPlayerError(msg)}
              containerWidth={playerWidth}
            />
          )}

          {playerError && (
            <View className="mx-4 mt-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2">
              <Text className="text-xs text-destructive">{playerError}</Text>
            </View>
          )}
        </View>

        {isLg ? (
          <View className="min-h-0 shrink-0" style={{ width: asideWidth }}>
            {channelListPanel}
          </View>
        ) : (
          channelListPanel
        )}
      </View>
    </PageContainer>
  );
}
