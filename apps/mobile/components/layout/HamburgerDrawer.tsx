import { Clock } from 'lucide-react-native';
import React, { useRef, useEffect } from 'react';
import {
  View, Text, ScrollView, useWindowDimensions,
  Modal, Animated,
} from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigateStudyHref } from '@/lib/study-navigation';
import { useT } from '@/hooks/use-t';
import { BookMarked, BookOpen, BookText, Clapperboard, Gauge, Grid2X2, ClipboardCheck, Compass, FileText, Globe, ImageIcon, Languages, LayoutDashboard, MessageCircle, RotateCcw, Route, Tv, Upload } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { SIDEBAR_EDGE_MARGIN } from '@/components/ui/sidebar';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, type NavRouteId } from '@langplayer/shared';

const ICON_COLOR = ICON_MUTED;

// Nav items, gating and mobile paths come from `@langplayer/shared` (ADR-0060),
// shared with `NavBar` (the ≥768 header nav). Icons are mapped per surface here.

// Icons matching Next.js NAV_ICONS (apps/web/src/components/layout/header.tsx),
// keyed by the shared `NavRouteId`. Partial so a platform-only route can ship
// without an icon; every route the mobile registry resolves has one today.
const NAV_ICONS: Partial<Record<NavRouteId, React.JSX.Element>> = {
  dashboard: <LayoutDashboard size={16} color={ICON_COLOR} />,
  explore: <Compass size={16} color={ICON_COLOR} />,
  'live-tv': <Tv size={16} color={ICON_COLOR} />,
  'tv-shows': <Clapperboard size={16} color={ICON_COLOR} />,
  channels: <Tv size={16} color={ICON_COLOR} />,
  'local-media': <Upload size={16} color={ICON_COLOR} />,
  reader: <FileText size={16} color={ICON_COLOR} />,
  'web-reader': <Globe size={16} color={ICON_COLOR} />,
  epub: <BookOpen size={16} color={ICON_COLOR} />,
  'image-reader': <ImageIcon size={16} color={ICON_COLOR} />,
  dictionary: <BookMarked size={16} color={ICON_COLOR} />,
  grammar: <Languages size={16} color={ICON_COLOR} />,
  'word-list': <BookText size={16} color={ICON_COLOR} />,
  'level-test': <Gauge size={16} color={ICON_COLOR} />,
  'learning-path': <Route size={16} color={ICON_COLOR} />,
  'study-time': <Clock size={16} color={ICON_COLOR} />,
  review: <RotateCcw size={16} color={ICON_COLOR} />,
  tasks: <ClipboardCheck size={16} color={ICON_COLOR} />,
  apps: <Grid2X2 size={16} color={ICON_COLOR} />,
  'ai-chat': <MessageCircle size={16} color={ICON_COLOR} />,
};

interface HamburgerDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Measured height of the header bar — drawer panel starts right below it. */
  headerHeight: number;
}

export function HamburgerDrawer({ open, onClose, headerHeight }: HamburgerDrawerProps) {
  const t = useT();
  const { l2Lang } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const drawerWidth = Math.min(256, screenWidth * 0.6);
  // Tasks is textbook-only; the gating lives in the shared registry (ADR-0060).
  const navGroups = navGroupsFor({
    l2: l2Lang.code,
    platform: 'mobile',
    hasTextbook: hasTextbookForL2(l2Lang.code),
  });

  // Hidden position: fully off the right edge (resting position is
  // right: SIDEBAR_EDGE_MARGIN), so the floating panel clears the screen.
  const hiddenX = drawerWidth + SIDEBAR_EDGE_MARGIN + 16;
  // Animated value for slide-in from the right
  const translateX = useRef(new Animated.Value(hiddenX)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateX, {
        toValue: open ? 0 : hiddenX,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: open ? 1 : 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [open, translateX, overlayOpacity, hiddenX]);

  return (
    <Modal
      transparent
      visible={open}
      animationType="none"
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      {/* Semi-transparent overlay — tap to close */}
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'}
        className="absolute inset-0 bg-black/20"
        style={{ opacity: overlayOpacity }}
      >
        <Pressable className="flex-1" onPress={onClose} />
      </Animated.View>

      {/* Floating drawer panel — inset from the header and the screen edges
          (right/bottom) with rounded corners, matching the shared sidebar
          sheet so no panel ever touches the screen edges. */}
      <Animated.View
        className="absolute bg-background border border-border shadow-lg"
        style={{
          top: headerHeight + SIDEBAR_EDGE_MARGIN,
          bottom: insets.bottom + SIDEBAR_EDGE_MARGIN,
          right: SIDEBAR_EDGE_MARGIN,
          width: drawerWidth,
          borderRadius: 12,
          transform: [{ translateX }],
        }}
      >
        <ScrollView className="flex-1 p-4">
          {navGroups.map((group) => (
            <View key={group.label} className="mb-4">
              <Text className="mb-1 px-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t(`nav.${group.label.toLowerCase()}` as any)}
              </Text>
              {group.links.map((link) => (
                <Pressable
                  key={link.href}
                  className="flex-row items-center gap-3 rounded-lg px-3 py-2 active:bg-muted"
                  onPress={() => {
                    onClose();
                    // NOTE: tapping "Epub Reader" no longer closes an open book
                    // from the nav (same-route close via requestCloseReader) —
                    // that feature is disabled because it could feed back into
                    // the epub auto-open effect and create an open->close->
                    // reopen loop where a book could never be opened. The nav
                    // item is a plain navigation. Leaving the reader is the
                    // reader's own chromeless close button / back stack.
                    navigateStudyHref(link.href);
                  }}
                >
                  <View className="opacity-100">{NAV_ICONS[link.route]}</View>
                  <Text className="text-sm text-foreground">{t(link.key)}</Text>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}
