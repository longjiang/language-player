import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView, TextInput } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { apiClient } from '@langplayer/api-client';
import { baseCode } from '@langplayer/utils';
import { filterChannels, type ContentFacets } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { ChannelCard, type Channel } from '@/components/video/ChannelCard';
import { ContentFilterBar } from '@/components/video/ContentFilterBar';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log } from '@/lib/logger';

/** Options ordered by how many channels carry each value, most first. */
function facetOptions<T extends number | string>(values: (T | null | undefined)[]): T[] {
  const counts = new Map<T, number>();
  for (const value of values) {
    if (value == null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([value]) => value);
}

export default function ChannelsScreen() {
  const { l2Lang } = useLanguage();
  const t = useT();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  // SPEC-140: the directory is returned whole, so its filters are page-local
  // rather than a persisted preference.
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<number | null>(null);
  const [locale, setLocale] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiClient
      .get<Channel[]>('/channels', { params: { l2: baseCode(l2Lang.code) } })
      .then((data) => {
        if (cancelled) return;
        setChannels(Array.isArray(data) ? data : []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [l2Lang.code]);

  // Menus are built from the channels' dominant category/locale, so a filter
  // can never be offered that matches no channel.
  const facets: ContentFacets = useMemo(
    () => ({
      categories: facetOptions(channels.map((channel) => channel.category)),
      locales: facetOptions(channels.map((channel) => channel.locale)),
    }),
    [channels],
  );

  const filtered = useMemo(
    () => filterChannels(channels, title, category, locale),
    [channels, title, category, locale],
  );

  // A filter carried over from another language's directory would silently
  // empty this one; reset when the language changes.
  useEffect(() => {
    setTitle('');
    setCategory(null);
    setLocale(null);
  }, [l2Lang.code]);

  useEffect(() => {
    log('[LP Mobile] channels: filters', {
      l2: l2Lang.code,
      category,
      locale,
      total: channels.length,
      visible: filtered.length,
    });
  }, [category, locale, channels.length, filtered.length, l2Lang.code]);

  return (
    <PageContainer maxWidth="7xl">
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" className="flex-1" contentContainerStyle={{ paddingBottom: 32 }}>
        <View className="px-4 pt-4 pb-2">
          <Text className="text-3xl font-bold text-foreground">
            {t('msg.channels_for_l2', { l2: l2Lang.name })}
          </Text>
        </View>
        {loading ? (
          <View className="items-center py-20">
            <ActivityIndicator size="large" className="text-primary" />
          </View>
        ) : channels.length === 0 ? (
          <Text className="py-16 text-center text-base text-muted-foreground">
            {t('msg.no_channels_found')}
          </Text>
        ) : (
          <>
            <View className="flex-row flex-wrap items-center gap-x-2 px-4 pb-2">
              <TextInput
                className="min-w-0 flex-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground"
                accessibilityLabel={t('placeholder.filter_by_title')}
                placeholder={t('placeholder.filter_by_title')}
                placeholderTextColor={ICON_MUTED}
                value={title}
                onChangeText={setTitle}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
                returnKeyType="search"
              />
              <ContentFilterBar
                category={category}
                locale={locale}
                facets={facets}
                onCategoryChange={setCategory}
                onLocaleChange={setLocale}
              />
            </View>
            {filtered.length === 0 ? (
              <Text className="py-16 text-center text-base text-muted-foreground">
                {t('msg.no_results')}
              </Text>
            ) : (
              <View className="flex-row flex-wrap gap-3 px-4 pt-2">
                {filtered.map((channel) => (
                  <View key={channel.channel_id} className="w-[48%]">
                    <ChannelCard channel={channel} />
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </PageContainer>
  );
}
