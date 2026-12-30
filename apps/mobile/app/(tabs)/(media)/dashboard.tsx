import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  useWindowDimensions,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LayoutDashboard, SlidersHorizontal } from 'lucide-react-native';
import {
  dashboardColumnsForWidth,
  enabledDashboardWidgets,
  packDashboardAuto,
  type DashboardPlacement,
} from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useReducedMotion } from '@/hooks/use-ui-motion';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSettingsDialog } from '@/contexts/SettingsDialogContext';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeading } from '@/components/ui/page-heading';
import { usePalette } from '@/hooks/use-palette';
import { panel } from '@/components/ui/presentation';
import { WidgetSkeleton } from '@/components/dashboard/widget-state';
import { renderWidget } from '@/components/dashboard/render-widget';
import { subscribeDashboardScrollToTop } from '@/lib/dashboard-events';
import { log } from '@/lib/logger';

const GRID_GAP = 12;

/**
 * SPEC-146 mobile dashboard. A square-cell grid with 2/4/6/8 columns at the
 * shared breakpoints (<640, 640–1023, 1024–1279, ≥1280 — the same ones as the
 * video grid), packed by the shared deterministic auto-fill packer. Rotation,
 * split view and window resizes recompute the layout immediately; there is no
 * leaf node from the packer that is not an enabled widget.
 */
export default function DashboardScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const reduceMotion = useReducedMotion();
  const { loaded: settingsLoaded, cloudHydrated, dashboard } = useSettingsContext();
  const { openSettings } = useSettingsDialog();
  const t = useT();
  const colors = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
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
    scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }), [reduceMotion]);

  // A language switch replaces every widget's content; page positions start at
  // page one because the carousel state keys include the L2.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [l1Lang.code, l2Lang.code]);

  const ready = settingsLoaded && cloudHydrated;
  const placements = useMemo<DashboardPlacement[]>(
    () => packDashboardAuto({ columns, enabled: ready ? enabledDashboardWidgets(dashboard) : undefined }),
    [columns, dashboard, ready],
  );

  // Cell side = (content width − horizontal gaps) / columns, per the spec.
  // The PageContainer caps the content at 1280 (web's max-w-7xl) and px-4 is
  // the page's 16px gutter.
  const contentWidth = Math.min(width, 1280) - 32;
  const cellSide = Math.max(0, (contentWidth - GRID_GAP * (columns - 1)) / columns);
  // Portrait/square cells: a 2×2 widget is square, a 2×1 is half as wide as high.
  const rows = placements.reduce((max, p) => Math.max(max, p.row + p.rows), 0);
  const gridHeight = rows * cellSide + Math.max(0, rows - 1) * GRID_GAP;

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
        <View className={`flex-wrap items-center gap-2 px-4 py-3 sm:py-4 ${l1Lang.direction === 'rtl' ? 'flex-row-reverse' : 'flex-row'}`}>
          <PageHeading compact icon={LayoutDashboard} className="min-w-[140px] flex-1" testID="dashboard-title"
            title={t('dashboard.page_title', { language: t(`lang.${l2Code}`) })} />
          <Pressable onPress={() => openSettings('dashboard')} accessibilityRole="button"
            testID="dashboard-customize" style={{ direction: l1Lang.direction }} className="min-h-11 flex-row items-center gap-1.5 rounded-xl px-2 active:bg-muted">
            <SlidersHorizontal size={16} color={colors.highlightForeground} />
            <Text className="text-sm font-semibold text-highlight-foreground">{t('dashboard.customize')}</Text>
          </Pressable>
        </View>

        {ready && placements.length === 0 ? (
          <View className="px-4" testID="dashboard-empty">
            <View className="items-center justify-center rounded-2xl border-2 border-dashed border-border bg-card px-6 py-16">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-muted">
                <LayoutDashboard size={28} color={colors.mutedForeground} />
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
            testID={ready ? 'dashboard-grid' : 'dashboard-pending'}
            accessibilityRole={ready ? undefined : 'progressbar'}
            accessibilityLabel={ready ? undefined : t('msg.loading')}
          >
            {placements.map((placement) => (
              <View
                key={placement.id}
                testID={ready ? `dashboard-cell-${placement.id}` : undefined}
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
                {ready ? renderWidget(placement.id, refreshToken, profileLevel, {
                  cols: placement.cols,
                  rows: placement.rows,
                }) : (
                  <View className={panel + ' flex-1 overflow-hidden'} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <WidgetSkeleton variant={placement.rows > 1 ? 'grid' : 'strip'} columns={placement.cols} />
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </PageContainer>
  );
}
