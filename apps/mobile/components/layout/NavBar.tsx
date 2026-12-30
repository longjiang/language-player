import { useSegments } from 'expo-router';
import { cn } from '@/lib/utils';
import React from 'react';
import { View, Text, Platform } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { navigateStudyHref } from '@/lib/study-navigation';
import { useT } from '@/hooks/use-t';
import { e2e } from '@/lib/e2e';
import { ChevronDown, Menu } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, type NavRouteId } from '@langplayer/shared';

/**
 * SF Symbol per nav route. Android's PopupMenu renders text only, so this map is
 * used on iOS exclusively. The list itself, its gating and the mobile paths come
 * from `@langplayer/shared` (ADR-0060) — there is no local copy to drift.
 */
const SF_SYMBOLS: Partial<Record<NavRouteId, string>> = {
  dashboard: 'rectangle.grid.2x2',
  explore: 'safari',
  'live-tv': 'tv',
  'tv-shows': 'play.rectangle',
  channels: 'play.tv',
  'local-media': 'arrow.up.doc',
  reader: 'doc.text',
  'web-reader': 'globe',
  epub: 'book',
  'image-reader': 'photo',
  dictionary: 'book.closed',
  grammar: 'text.book.closed',
  'word-list': 'list.bullet.rectangle',
  'level-test': 'gauge',
  'learning-path': 'map',
  'study-time': 'clock',
  review: 'arrow.clockwise',
  tasks: 'checklist',
  'ai-chat': 'bubble.left',
  apps: 'square.grid.2x2',
};

/**
 * The phone groups destinations in one native menu. Tablets expose each
 * group separately. Both use the same registry and current route.
 */
export function NavBar({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const colors = usePalette();
  const path = ('/' + useSegments().join('/')).replace(/\/index$/, '');
  const { l2Lang } = useLanguage();
  // Tasks is textbook-only; the gating lives in the shared registry (ADR-0060).
  const navGroups = navGroupsFor({
    l2: l2Lang.code,
    platform: 'mobile',
    hasTextbook: hasTextbookForL2(l2Lang.code),
  });

  const navigate = (href: string) => {
    // NOTE: tapping "Epub Reader" no longer closes an open book from the nav
    // menu (same-route close via requestCloseReader). That feature is disabled
    // because it could feed back into the epub auto-open effect and create an
    // open->close->reopen loop where a book could never be opened. The escape
    // hatches for leaving the reader are its own chromeless close button and
    // the back stack; the nav item is a plain navigation.
    navigateStudyHref(href);
  };

  const groups = navGroups.map(group => ({
    id: group.label,
    title: t(`nav.${group.label.toLowerCase()}` as any),
    displayInline: Platform.OS === 'ios',
    subactions: group.links.map(link => ({
      id: link.href,
      title: t(link.key),
      image: Platform.OS === 'ios' ? SF_SYMBOLS[link.route] : undefined,
      imageColor: colors.mutedForeground,
      state: link.href === path ? 'on' as const : 'off' as const,
    })),
  }));

  if (compact) return (
    <MenuView actions={groups} onPressAction={({ nativeEvent }) => navigate(nativeEvent.event)}>
      <Pressable accessibilityRole="button" className="h-11 w-11 items-center justify-center rounded-lg active:bg-muted"
        accessibilityLabel={groups.map(group => group.title).join(', ')} {...e2e('header-hamburger-button')}>
        <Menu size={22} color={colors.foreground} />
      </Pressable>
    </MenuView>
  );

  return (
    <View className="shrink flex-row items-center gap-1">
      {groups.map((group) => {
        const selected = group.subactions.some(action => action.state === 'on');
        return (
          <MenuView
            key={group.id}
            style={{ flexShrink: 1 }}
            onPressAction={({ nativeEvent }) => navigate(nativeEvent.event)}
            actions={group.subactions}
          >
            <Pressable accessibilityRole="button" accessibilityState={{ selected }}
              className="min-h-14 flex-row items-center justify-center gap-1 px-2 active:bg-muted lg:px-3">
              <Text className={cn('shrink text-sm', selected ? 'font-semibold text-highlight-foreground' : 'font-medium text-foreground')}>
                {group.title}
              </Text>
              {selected && <View pointerEvents="none" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-highlight-foreground" />}
              <ChevronDown size={14} color={selected ? colors.highlightForeground : colors.mutedForeground} />
            </Pressable>
          </MenuView>
        );
      })}
    </View>
  );
}
