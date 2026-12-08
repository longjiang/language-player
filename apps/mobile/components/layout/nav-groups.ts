import { hasTextbookForL2 } from '@langplayer/textbooks';
import { supportsWordList } from '@langplayer/shared';

/**
 * The single source of truth for mobile navigation.
 *
 * Both mobile surfaces read this list: `NavBar` (persistent header nav at ≥768,
 * SPEC-052 Phase 3) and `HamburgerDrawer` (phones). They previously each kept
 * their own copy, which let the tablet nav silently fall behind — Word List
 * (SPEC-126), Level Test (SPEC-127) and Learning Path (SPEC-129) were added to
 * the drawer only, so iPads never showed them. Keep the link list here and map
 * `icon` to each surface's own icon set.
 */

/**
 * Semantic icon name. Each surface maps it to its own icon set — SF Symbols for
 * the iOS `MenuView` popovers, lucide components for the drawer rows.
 */
export type NavIcon =
  | 'explore'
  | 'live-tv'
  | 'tv-shows'
  | 'channels'
  | 'local-media'
  | 'reader'
  | 'web-reader'
  | 'epub'
  | 'image-reader'
  | 'dictionary'
  | 'word-list'
  | 'level-test'
  | 'learning-path'
  | 'review'
  | 'tasks'
  | 'ai-chat';

export interface NavLink {
  key: string;
  href: string;
  icon: NavIcon;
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
}

export interface NavGroup {
  label: string;
  links: NavLink[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Media',
    links: [
      { key: 'title.explore', href: '/(tabs)/(media)', icon: 'explore' },
      { key: 'title.live_tv', href: '/(tabs)/(media)/live-tv', icon: 'live-tv' },
      { key: 'title.tv_shows', href: '/(tabs)/(media)/tv-shows', icon: 'tv-shows' },
      { key: 'title.channels', href: '/(tabs)/(media)/channels', icon: 'channels' },
      { key: 'title.local_media', href: '/(tabs)/(media)/local-media', icon: 'local-media' },
    ],
  },
  {
    label: 'Reading',
    links: [
      { key: 'title.notes_reader', href: '/(tabs)/(reading)', icon: 'reader' },
      { key: 'title.web_reader', href: '/(tabs)/(reading)/web-reader', icon: 'web-reader' },
      { key: 'title.epub_reader', href: '/(tabs)/(reading)/epub', icon: 'epub' },
      { key: 'title.image_reader', href: '/(tabs)/(reading)/image-reader', icon: 'image-reader' },
    ],
  },
  {
    // Order mirrors web's Study group (apps/web/src/components/layout/header.tsx):
    // dictionary → word list → level test → learning path → review → tasks → AI chat.
    // Web's `title.grammar` item is intentionally absent — grammar has no mobile
    // screen yet (SPEC-119), and SPEC-052 requires the same destinations, not an
    // item that 404s.
    label: 'Study',
    links: [
      { key: 'title.dictionary', href: '/(tabs)/(vocab)', icon: 'dictionary' },
      { key: 'title.word_list', href: '/(tabs)/(vocab)/word-list', icon: 'word-list', requiresWordList: true },
      { key: 'title.level_test', href: '/(tabs)/(vocab)/level-test', icon: 'level-test', requiresWordList: true },
      { key: 'title.learning_path', href: '/(tabs)/(vocab)/learning-path', icon: 'learning-path' },
      { key: 'title.review', href: '/(tabs)/(vocab)/review', icon: 'review' },
      { key: 'title.tasks', href: '/(tabs)/(vocab)/tasks', icon: 'tasks', requiresTextbook: true },
      { key: 'title.ai_chat', href: '/(tabs)/(vocab)/ai-chat', icon: 'ai-chat' },
    ],
  },
];

/**
 * The nav groups for one L2.
 *
 * `Tasks` is the interactive-textbook feature, and a textbook exists only for
 * some L2s (today: `zh` — "Tasks for Life in China (HSK 4)"). For an L2 with no
 * corpus the item is dropped entirely rather than opening an empty picker
 * (SPEC-095 § "Initial L2 scope"). `hasTextbookForL2` reads the textbook
 * catalogue, so a second book needs no change here.
 *
 * Word List and Level Test drop out for an L2 without word-list data (SPEC-126),
 * matching web's `requiresWordList` rule.
 */
export function navGroupsFor(l2: string): NavGroup[] {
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
