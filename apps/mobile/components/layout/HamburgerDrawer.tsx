import React, { useRef, useEffect } from 'react';
import {
  View, Text, ScrollView, useWindowDimensions,
  Modal, Animated,
} from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { BookMarked, BookOpen, BookText, Clapperboard, Gauge, ClipboardCheck, Compass, FileText, Globe, ImageIcon, MessageCircle, RotateCcw, Route, Tv, Upload } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { SIDEBAR_EDGE_MARGIN } from '@/components/ui/sidebar';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { supportsWordList } from '@langplayer/shared';

const ICON_COLOR = ICON_MUTED;

// ── Same nav structure + icons as web (apps/web/src/components/layout/header.tsx) ──

interface NavGroup {
  label: string;
  links: {
    key: string;
    href: string;
    /**
     * Only available when the current L2 has a textbook (SPEC-095 § "Initial L2
     * scope"). Set on `Tasks`, the textbook feature, so an L2 with no corpus does
     * not show an item that leads to an empty picker.
     */
    requiresTextbook?: boolean;
    /**
     * Only available when the L2 has Word List data (SPEC-126): HSK for
     * `zh`/`lzh`, CEFR bands for `WORD_LIST_BAND_L2S`. Mirrors web's nav rule.
     */
    requiresWordList?: boolean;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Media',
    links: [
      { key: 'title.explore', href: '/(tabs)/(media)' },
      { key: 'title.live_tv', href: '/(tabs)/(media)/live-tv' },
      { key: 'title.tv_shows', href: '/(tabs)/(media)/tv-shows' },
      { key: 'title.channels', href: '/(tabs)/(media)/channels' },
      { key: 'title.local_media', href: '/(tabs)/(media)/local-media' },
    ],
  },
  {
    label: 'Reading',
    links: [
      { key: 'title.notes_reader', href: '/(tabs)/(reading)' },
      { key: 'title.web_reader', href: '/(tabs)/(reading)/web-reader' },
      { key: 'title.epub_reader', href: '/(tabs)/(reading)/epub' },
      { key: 'title.image_reader', href: '/(tabs)/(reading)/image-reader' },
    ],
  },
  {
    label: 'Study',
    links: [
      { key: 'title.dictionary', href: '/(tabs)/(vocab)' },
      { key: 'title.word_list', href: '/(tabs)/(vocab)/word-list', requiresWordList: true },
      { key: 'title.level_test', href: '/(tabs)/(vocab)/level-test', requiresWordList: true },
      { key: 'title.learning_path', href: '/(tabs)/(vocab)/learning-path' },
      { key: 'title.review', href: '/(tabs)/(vocab)/review' },
      { key: 'title.tasks', href: '/(tabs)/(vocab)/tasks', requiresTextbook: true },
      { key: 'title.ai_chat', href: '/(tabs)/(vocab)/ai-chat' },
    ],
  },
];

/**
 * The nav groups for one L2 — phone counterpart of `NavBar`'s, with the same
 * rule: `Tasks` exists only for an L2 that has a textbook (SPEC-095 § "Initial L2
 * scope").
 */
function navGroupsFor(l2: string): NavGroup[] {
  const hasTextbook = hasTextbookForL2(l2);
  const hasWordList = supportsWordList(l2);
  return NAV_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter(
      (link) =>
        (!link.requiresTextbook || hasTextbook) &&
        (!link.requiresWordList || hasWordList),
    ),
  }));
}

// Icons matching Next.js NAV_ICONS (apps/web/src/components/layout/header.tsx)
const NAV_ICONS: Record<string, React.JSX.Element> = {
  '(media)': <Compass size={16} color={ICON_COLOR} />,
  '(reading)': <FileText size={16} color={ICON_COLOR} />,
  '(vocab)': <BookMarked size={16} color={ICON_COLOR} />,
  tasks: <ClipboardCheck size={16} color={ICON_COLOR} />,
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
  'word-list': <BookText size={16} color={ICON_COLOR} />,
  'level-test': <Gauge size={16} color={ICON_COLOR} />,
  'learning-path': <Route size={16} color={ICON_COLOR} />,
  review: <RotateCcw size={16} color={ICON_COLOR} />,
  'ai-chat': <MessageCircle size={16} color={ICON_COLOR} />,
};

/** Extract last path segment as icon key (e.g., "/(tabs)/(media)/live-tv" → "live-tv"). */
function iconKey(href: string): string {
  const parts = href.split('/');
  return parts[parts.length - 1]!;
}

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
  // Tasks is textbook-only; see navGroupsFor.
  const navGroups = navGroupsFor(l2Lang.code);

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
                    router.push(link.href as any);
                  }}
                >
                  <View className="opacity-100">{NAV_ICONS[iconKey(link.href)]}</View>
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
