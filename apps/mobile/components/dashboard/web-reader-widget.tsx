import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Image, TextInput } from 'react-native';
import { router } from 'expo-router';
import { Globe, Search } from 'lucide-react-native';
import { readerInput } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import {
  loadVisitedSites,
  loadRecentReaderSearches,
  type VisitedSite,
} from '@/lib/reader-history';
import { ICON_MUTED, PLACEHOLDER_COLOR } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface WidgetData {
  sites: VisitedSite[];
  recentSearches: string[];
}

interface DataState {
  key: string;
  data: WidgetData;
}

function faviconUrlFor(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host ? `https://${host}/favicon.ico` : '';
  } catch {
    return '';
  }
}

/**
 * Web Reader — the latest visited page for this L2 plus up to two recent
 * searches. Both lists stay device-local (SPEC-145); side arrows page through
 * older visited pages while the chips stay fixed. With neither list, the
 * widget is the URL/search field plus four suggestion chips (News, Weather,
 * Food, Travel) that search that word (`?q=`), mirroring web.
 */
export function WebReaderWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const [state, setState] = useState<DataState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const l2 = l2Code;
    Promise.all([loadVisitedSites(l2), loadRecentReaderSearches(l2)])
      .then(([sites, searches]) => {
        if (cancelled) return;
        setState({ key: l2, data: { sites, recentSearches: searches } });
      })
      .catch(() => {
        if (!cancelled) setState({ key: l2, data: { sites: [], recentSearches: [] } });
      });
    return () => { cancelled = true; };
  }, [l2Code, refreshToken]);

  const current = state?.key === l2Code ? state.data : null;
  const sites = current?.sites ?? [];
  const searches = useMemo(() => (current?.recentSearches ?? []).slice(0, 2), [current]);
  const readerHref = '/(tabs)/(reading)/web-reader';
  const inputHref = `${readerHref}?focus=1`;

  return (
    <DashboardWidgetShell
      id="web-reader"
      title={t('title.web_reader')}
      onTitlePress={() => router.push(readerHref as any)}
      icon={Globe}
      bodyClassName="min-h-0"
    >
      {!!current && sites.length > 0 && <WebReaderSearchForm compact />}
      {!current ? (
        <WidgetSkeleton variant="lines" />
      ) : sites.length === 0 && searches.length === 0 ? (
        <WebReaderSearchForm />
      ) : sites.length === 0 ? (
        <WebReaderBody sites={[]} searches={searches} readerHref={readerHref} inputHref={inputHref} />
      ) : (
        <WidgetCarousel
          items={sites}
          stateKey={`web-reader:${l2Code}`}
          ariaLabel={t('title.web_reader')}
          itemsPerPage={1}
          renderPage={(pageItems) => (
            <WebReaderBody
              sites={pageItems}
              paged={sites.length > 1}
              searches={searches}
              readerHref={readerHref}
              inputHref={inputHref}
            />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

/** The empty widget is the URL/search field plus four L1 suggestion chips. */
function WebReaderSearchForm({ compact = false }: { compact?: boolean } = {}) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const [value, setValue] = useState('');
  const readerHref = '/(tabs)/(reading)/web-reader';
  const placeholder = t('placeholder.paste_url', { l2: t(`lang.${l2Lang.code}`) });
  // Suggestions are shown in the interface language (L1), matching the
  // placeholder and the rest of the dashboard; the same text is the query.
  const suggestions = [
    t('title.news'),
    t('dashboard.suggestion_weather'),
    t('dashboard.suggestion_food'),
    t('dashboard.suggestion_travel'),
  ];

  function submit() {
    const parsed = readerInput(value);
    if (parsed.kind === 'empty') return;
    if (parsed.kind === 'url') {
      router.push(`${readerHref}?url=${encodeURIComponent(parsed.url)}` as any);
      return;
    }
    if (parsed.kind === 'query') {
      router.push(`${readerHref}?q=${encodeURIComponent(parsed.query)}` as any);
      return;
    }
    router.push(`${readerHref}?focus=1` as any);
  }

  return (
    <View className={compact ? 'shrink-0 px-3 pt-1' : 'flex-1 justify-center gap-1.5 px-2.5 pb-2'}>
      <View className="relative w-full">
        <View pointerEvents="none" className="absolute bottom-0 left-2.5 top-0 z-10 justify-center">
          <Search size={14} color={ICON_MUTED} />
        </View>
        <TextInput
          value={value}
          onChangeText={(next) => setValue(next)}
          onSubmitEditing={submit}
          accessibilityLabel={t('action.enter_url_or_search')}
          placeholder={placeholder}
          placeholderTextColor={PLACEHOLDER_COLOR}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground"
          testID="dashboard-web-reader-input"
        />
      </View>
      {!compact && (<View
        className="flex-row flex-wrap items-center gap-1.5 overflow-hidden"
        accessibilityLabel={t('label.suggested')}
      >
        {suggestions.map((query) => (
          <Pressable
            key={query}
            onPress={() => router.push(`${readerHref}?q=${encodeURIComponent(query)}` as any)}
            accessibilityRole="link"
            accessibilityLabel={query}
            hitSlop={{ top: 10, bottom: 10 }}
            className="min-h-6 min-w-0 max-w-full flex-row items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5"
          >
            <Search size={10} color={ICON_MUTED} />
            <Text className="text-[11px] text-muted-foreground" numberOfLines={1}>
              {query}
            </Text>
          </Pressable>
        ))}
      </View>)}
    </View>
  );
}

function WebReaderBody({
  paged = false,
  sites,
  searches,
  readerHref,
  inputHref,
}: {
  paged?: boolean;
  sites: readonly VisitedSite[];
  searches: string[];
  readerHref: string;
  inputHref: string;
}) {
  const t = useT();
  const site = sites[0];
  return (
    <View className={`flex-1 justify-center gap-1.5 pb-2 pt-0.5 ${paged ? 'px-3' : 'px-2'}`}>
      <View>
        {site ? (
          <VisitedSiteTile site={site} readerHref={readerHref} />
        ) : (
          <Pressable
            onPress={() => router.push(inputHref as any)}
            accessibilityRole="link"
            className="min-h-11 w-full flex-row items-center gap-2 rounded-lg border border-dashed border-border px-2"
          >
            <Search size={14} color={ICON_MUTED} />
            <Text className="text-xs text-muted-foreground" numberOfLines={2}>
              {t('action.enter_url_or_search')}
            </Text>
          </Pressable>
        )}
      </View>
      {searches.length > 0 && (
        <View className="flex-row items-center gap-1.5">
          {searches.map((query) => (
            <Pressable
              key={query}
              onPress={() => router.push(`${readerHref}?q=${encodeURIComponent(query)}` as any)}
              accessibilityRole="link"
              accessibilityLabel={query}
              hitSlop={6}
              className="min-h-6 min-w-0 max-w-full flex-row items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2"
            >
              <Search size={12} color={ICON_MUTED} />
              <Text className="text-[11px] text-muted-foreground" numberOfLines={1}>
                {query}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function VisitedSiteTile({
  site,
  readerHref,
}: {
  site: VisitedSite;
  readerHref: string;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  const icon = faviconUrlFor(site.url);
  return (
    <Pressable
      onPress={() => router.push(`${readerHref}?url=${encodeURIComponent(site.url)}` as any)}
      accessibilityRole="link"
      accessibilityLabel={site.title}
      className="min-h-8 min-w-0 flex-row items-center gap-2 rounded-lg border border-border bg-muted/30 px-2 py-0.5"
    >
      {icon && !iconFailed ? (
        <Image
          source={{ uri: icon }}
          style={{ width: 16, height: 16, borderRadius: 2 }}
          onError={() => setIconFailed(true)}
        />
      ) : (
        <Globe size={16} color={ICON_MUTED} />
      )}
      <Text className="min-w-0 flex-1 text-xs font-medium leading-snug text-foreground" numberOfLines={2}>
        {site.title}
      </Text>
    </Pressable>
  );
}
