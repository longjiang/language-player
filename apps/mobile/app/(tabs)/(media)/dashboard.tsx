import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LayoutDashboard } from 'lucide-react-native';
import {
  dashboardColumnsForWidth,
  enabledDashboardWidgets,
  packDashboardAuto,
  type DashboardPlacement,
  type DashboardWidgetId,
  type DashboardWidgetSize,
} from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSettingsDialog } from '@/contexts/SettingsDialogContext';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { PageContainer } from '@/components/layout/PageContainer';
import { WidgetSkeleton } from '@/components/dashboard/widget-state';
import { ContinueWatchingWidget } from '@/components/dashboard/continue-watching-widget';
import { ExploreMediaWidget } from '@/components/dashboard/explore-media-widget';
import { PlaylistsWidget } from '@/components/dashboard/playlists-widget';
import { LikedVideosWidget } from '@/components/dashboard/liked-videos-widget';
import { ReviewWidget } from '@/components/dashboard/review-widget';
import { ImageReaderWidget } from '@/components/dashboard/image-reader-widget';
import { BooksWidget } from '@/components/dashboard/books-widget';
import { WebReaderWidget } from '@/components/dashboard/web-reader-widget';
import { TvShowsWidget } from '@/components/dashboard/tv-shows-widget';
import { LiveTvWidget } from '@/components/dashboard/live-tv-widget';
import { ChannelsWidget } from '@/components/dashboard/channels-widget';
import { NotesWidget } from '@/components/dashboard/notes-widget';
import { AiChatWidget } from '@/components/dashboard/ai-chat-widget';
import { SavedWordsWidget } from '@/components/dashboard/saved-words-widget';
import { StudyToolsWidget } from '@/components/dashboard/study-tools-widget';
import { subscribeDashboardScrollToTop } from '@/lib/dashboard-events';
import { log } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';

const GRID_GAP = 16;

function renderWidget(
  id: DashboardWidgetId,
  refreshToken: number,
  profileLevel: number | undefined,
  size: DashboardWidgetSize,
) {
  const shared = { refreshToken, profileLevel, size };
  switch (id) {
    case 'continue-watching': return <ContinueWatchingWidget {...shared} />;
    case 'explore-media': return <ExploreMediaWidget {...shared} />;
    case 'playlists': return <PlaylistsWidget {...shared} />;
    case 'liked-videos': return <LikedVideosWidget {...shared} />;
    case 'review': return <ReviewWidget {...shared} />;
    case 'image-reader': return <ImageReaderWidget {...shared} />;
    case 'books': return <BooksWidget {...shared} />;
    case 'web-reader': return <WebReaderWidget {...shared} />;
    case 'tv-shows': return <TvShowsWidget {...shared} />;
    case 'live-tv': return <LiveTvWidget {...shared} />;
    case 'channels': return <ChannelsWidget {...shared} />;
    case 'notes': return <NotesWidget {...shared} />;
    case 'ai-chat': return <AiChatWidget {...shared} />;
    case 'saved-words': return <SavedWordsWidget {...shared} />;
    case 'study-tools': return <StudyToolsWidget {...shared} />;
  }
}

/**
 * SPEC-146 mobile dashboard. A square-cell grid with 2/4/6/8 columns at the
 * shared breakpoints (<640, 640–1023, 1024–1279, ≥1280 — the same ones as the
 * video grid), packed by the shared deterministic auto-fill packer. Rotation,
 * split view and window resizes recompute the layout immediately; there is no
 * leaf node from the packer that is not an enabled widget.
 */
export default function DashboardScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { loading: authLoading } = useAuth();
  const { loaded: settingsLoaded, cloudHydrated, dashboard } = useSettingsContext();
  const { openSettings } = useSettingsDialog();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const l2Code = baseCode(l2Lang.code);
  const { level: profileLevel } = useProgress(l2Code);
  const columns = dashboardColumnsForWidth(width);
  const [refreshToken, setRefreshToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const refresh = useCallback(() => setRefreshToken((n) => n + 1), []);

  // Back from a destination / returning to the tab refreshes widgets whose
  // actions may have changed their data. Widgets keep their previous content
  // while this runs; only a first load shows a skeleton. The first focus is
  // the mount itself and is skipped.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      log('[LP Mobile] dashboard: focus refresh', { l2: l2Code });
      refresh();
    }, [l2Code, refresh]),
  );

  // Logo activation while already on the dashboard scrolls it to the top
  // (mobile's documented platform difference; web goes to /index).
  useEffect(() => subscribeDashboardScrollToTop(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }), []);

  // A language switch replaces every widget's content; page positions start at
  // page one because the carousel state keys include the L2.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [l1Lang.code, l2Lang.code]);

  const ready = settingsLoaded && cloudHydrated;
  const placements = useMemo<DashboardPlacement[]>(
    () => packDashboardAuto({ columns, enabled: enabledDashboardWidgets(dashboard) }),
    [columns, dashboard],
  );
  const pendingPlacements = useMemo(() => packDashboardAuto({ columns }), [columns]);

  // Cell side = (content width − horizontal gaps) / columns, per the spec.
  // The PageContainer caps the content at 1280 (web's max-w-7xl) and px-4 is
  // the page's 16px gutter.
  const contentWidth = Math.min(width, 1280) - 32;
  const cellSide = Math.max(0, (contentWidth - GRID_GAP * (columns - 1)) / columns);
  // Portrait/square cells: a 2×2 widget is square, a 2×1 is half as wide as high.
  const rows = placements.reduce((max, p) => Math.max(max, p.row + p.rows), 0);
  const gridHeight = rows * cellSide + Math.max(0, rows - 1) * GRID_GAP;
  const pendingRows = pendingPlacements.reduce((max, p) => Math.max(max, p.row + p.rows), 0);

  const settingsSubtitle = t('dashboard.subtitle');
  void authLoading; void height;

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refresh();
    setTimeout(() => setRefreshing(false), 600);
  }, [refresh]);

  return (
    <PageContainer maxWidth="7xl" testID="dashboard-screen">
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View className="px-4 pt-6 pb-4">
          <Text accessibilityRole="header" className="text-3xl font-bold text-foreground" testID="dashboard-title">
            {t('dashboard.page_title', { language: t(`lang.${l2Code}`) })}
          </Text>
          <DashboardSubtitle template={settingsSubtitle} />
        </View>

        {!ready ? (
          <View className="px-4" testID="dashboard-pending" accessibilityRole="progressbar" accessibilityLabel={t('msg.loading')}>
            {pendingPlacements.map((p) => (
              <View
                key={p.id}
                style={{ height: p.rows > 1 ? cellSide * 2 + GRID_GAP : Math.min(112, cellSide) }}
                className="mb-4 items-center justify-center rounded-2xl border border-border bg-card p-3"
              >
                <ActivityIndicator size="small" color={ICON_MUTED} />
              </View>
            ))}
            {pendingRows === 0 && <WidgetSkeleton variant="lines" />}
          </View>
        ) : placements.length === 0 ? (
          <View className="px-4" testID="dashboard-empty">
            <View className="items-center justify-center rounded-2xl border-2 border-dashed border-border bg-card px-6 py-16">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-muted">
                <LayoutDashboard size={28} color={ICON_MUTED} />
              </View>
              <Text className="mt-4 text-lg font-semibold text-foreground">{t('dashboard.empty_title')}</Text>
              <Text className="mt-1 max-w-md text-center text-sm text-muted-foreground">
                {t('dashboard.empty_description')}
              </Text>
              <Pressable
                onPress={() => openSettings('dashboard')}
                accessibilityRole="button"
                accessibilityLabel={t('dashboard.empty_action')}
                className="mt-5 min-h-11 items-center justify-center rounded-lg bg-primary px-4"
                testID="dashboard-empty-settings"
              >
                <Text className="text-sm font-medium text-primary-foreground">{t('dashboard.empty_action')}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View
            className="mx-4"
            style={{ height: gridHeight }}
            testID="dashboard-grid"
            accessibilityLabel={`${columns} columns`}
          >
            {placements.map((placement) => (
              <View
                key={placement.id}
                testID={`dashboard-cell-${placement.id}`}
                style={{
                  position: 'absolute',
                  top: placement.row * (cellSide + GRID_GAP),
                  // RTL mirrors the grid: physical left = right edge of the logical col.
                  left: (l1Lang.direction === 'rtl'
                    ? columns - placement.col - placement.cols
                    : placement.col) * (cellSide + GRID_GAP),
                  width: placement.cols * cellSide + (placement.cols - 1) * GRID_GAP,
                  height: placement.rows * cellSide + (placement.rows - 1) * GRID_GAP,
                }}
              >
                {renderWidget(placement.id, refreshToken, profileLevel, {
                  cols: placement.cols,
                  rows: placement.rows,
                })}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </PageContainer>
  );
}

/**
 * Renders the localized dashboard subtitle whose `<settings>` tag becomes an
 * inline link to Settings > Dashboard while the surrounding text stays muted.
 */
function DashboardSubtitle({ template }: { template: string }) {
  const parts = template.split(/<\/?settings>/);
  const openDashboardSettings = () => router.push('/(tabs)/(me)/settings/dashboard' as any);
  return (
    <Text className="mt-1 text-sm text-muted-foreground" testID="dashboard-subtitle">
      {parts.map((part, index) => index === 1 ? (
        <Text
          key={index}
          accessibilityRole="link"
          className="font-medium text-primary underline"
          onPress={openDashboardSettings}
        >
          {part}
        </Text>
      ) : part)}
    </Text>
  );
}
