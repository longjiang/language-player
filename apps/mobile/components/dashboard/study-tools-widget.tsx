import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { navigateStudyHref } from '@/lib/study-navigation';
import { BookMarked, BookText, Gauge, GraduationCap, Grid2X2, Languages, Route, type LucideIcon } from 'lucide-react-native';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, type NavRouteId } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { ICON_PRIMARY } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { DashboardLevelBadge } from './dashboard-badges';
import type { DashboardWidgetProps } from './widget-types';

const SHORTCUT_ORDER: NavRouteId[] = ['dictionary', 'word-list', 'learning-path', 'level-test', 'apps', 'grammar'];
const SHORTCUT_ICONS: Partial<Record<NavRouteId, LucideIcon>> = {
  dictionary: BookMarked,
  'word-list': BookText,
  'learning-path': Route,
  'level-test': Gauge,
  apps: Grid2X2,
  grammar: Languages,
};


/**
 * Study Tools — direct shortcuts, gated by the shared navigation registry
 * (SPEC-146). It is an action widget, not a content widget: no header chevron,
 * no carousel and no empty/loading state. It uses the mobile platform registry
 * so the same feature gates apply as the rest of the mobile app.
 */
export function StudyToolsWidget({ profileLevel }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const study = navGroupsFor({
    l2: l2Code,
    platform: 'mobile',
    hasTextbook: hasTextbookForL2(l2Code),
  }).find((group) => group.label === 'Study');

  const shortcuts = SHORTCUT_ORDER.flatMap((route) => {
    const link = study?.links.find((item) => item.route === route);
    if (!link) return [];
    return [{ ...link, icon: SHORTCUT_ICONS[route] ?? BookMarked }];
  });

  return (
    <DashboardWidgetShell
      id="study-tools"
      title={t('title.study_tools')}
      icon={GraduationCap}
      showChevron={false}
      badge={<DashboardLevelBadge level={profileLevel} l2Code={l2Code} />}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      <View className="flex-1 flex-row gap-1">
        {shortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <Pressable
              key={shortcut.route}
              onPress={() => navigateStudyHref(shortcut.href)}
              accessibilityRole="link"
              accessibilityLabel={t(shortcut.key)}
              className="min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 py-1"
            >
              <Icon size={24} color={ICON_PRIMARY} />
              <Text className="w-full text-center text-xs font-medium leading-snug text-muted-foreground" numberOfLines={2}>
                {t(shortcut.key)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </DashboardWidgetShell>
  );
}
