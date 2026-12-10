import React from 'react';
import { View, Text, Platform } from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import { Pressable } from '@/components/ui/pressable';
import { router } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { ChevronDown } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, type NavRouteId } from '@langplayer/shared';

/**
 * SF Symbol per nav route. Android's PopupMenu renders text only, so this map is
 * used on iOS exclusively. The list itself, its gating and the mobile paths come
 * from `@langplayer/shared` (ADR-0060) — there is no local copy to drift.
 */
const SF_SYMBOLS: Partial<Record<NavRouteId, string>> = {
  explore: 'safari',
  'live-tv': 'tv',
  'tv-shows': 'play.rectangle',
  channels: 'play.tv',
  'local-media': 'arrow.up.doc',
  reader: 'doc.text',
  'web-reader': 'globe',
  epub: 'book',
  'image-reader': 'photo',
  dictionary: 'character.book.closed',
  grammar: 'text.book.closed',
  'word-list': 'list.bullet.rectangle',
  'level-test': 'gauge',
  'learning-path': 'map',
  review: 'arrow.clockwise',
  tasks: 'checklist',
  'ai-chat': 'bubble.left.and.bubble.right',
};

/**
 * Desktop/tablet navigation bar — each group renders a native UIMenu popover
 * (iOS) / PopupMenu (Android) anchored to the group button. Mirrors web
 * Header's md+ dropdowns.
 *
 * The items are shared with `HamburgerDrawer` through the registry, so the
 * tablet surface cannot fall behind the phone drawer (SPEC-052 Phase 3).
 */
export function NavBar() {
  const t = useT();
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
    router.push(href as any);
  };

  return (
    <View className="flex-row items-center gap-1">
      {navGroups.map((group) => (
        <MenuView
          key={group.label}
          onPressAction={({ nativeEvent }) => navigate(nativeEvent.event)}
          actions={group.links.map((link) => ({
            id: link.href,
            title: t(link.key),
            image: Platform.OS === 'ios' ? (SF_SYMBOLS[link.route] as any) : undefined,
            imageColor: ICON_PRIMARY,
          }))}
        >
          <Pressable className="flex-row items-center gap-0.5 rounded-lg px-3 py-1.5 active:bg-muted">
            <Text className="text-sm text-muted-foreground">
              {t(`nav.${group.label.toLowerCase()}` as any)}
            </Text>
            <ChevronDown size={14} color={ICON_MUTED} />
          </Pressable>
        </MenuView>
      ))}
    </View>
  );
}
