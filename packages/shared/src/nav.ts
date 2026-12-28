import { GET_APPS_URL } from './platforms';
import { baseLanguageCode, supportsWordList } from './word-list';
import { supportsLevelTest } from './level-test';

/**
 * The product navigation, defined once for web and mobile.
 *
 * Both apps render the same three groups on four surfaces:
 *
 * - web desktop dropdowns and the web mobile drawer (`apps/web/src/components/layout/header.tsx`)
 * - the mobile tablet nav bar and the mobile drawer
 *   (`apps/mobile/components/layout/{NavBar,HamburgerDrawer}.tsx`)
 *
 * Each surface used to keep its own copy of this list. Word List (SPEC-126),
 * Level Test (SPEC-127) and Learning Path (SPEC-129) were added to the phone
 * drawer only, so they never reached iPad until the two mobile copies were
 * merged — the web copy was already drifting for the same reason. ADR-0060
 * records the rule: **a nav item is added here, once.**
 *
 * This module is data and pure functions only — no React, no JSX, no platform
 * imports (ADR-0003). Each app maps `route` to its own icon component and, where
 * a link is not in its route map, does not render it.
 */

/**
 * A destination, not a URL. `route` doubles as the icon id: both apps key their
 * icon maps by these names (lucide on web and in the drawer, SF Symbols in the
 * iOS native menu).
 */
export type NavRouteId =
  | 'dashboard'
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
  | 'grammar'
  | 'word-list'
  | 'level-test'
  | 'learning-path'
  | 'study-time'
  | 'review'
  | 'tasks'
  | 'ai-chat'
  | 'apps';

export type NavPlatform = 'web' | 'mobile';

export type NavGroupLabel = 'Media' | 'Reading' | 'Study';

export interface NavLink {
  /** Translation key (`title.*`); resolved by the app's `t()`. */
  key: string;
  route: NavRouteId;
  /**
   * Platforms that render this item. Defaults to both. No link restricts the
   * platform today (grammar was web-only until SPEC-119 § Mobile port landed its
   * mobile screen); the field stays so a genuinely platform-specific item can
   * declare the gap here instead of leaving a hole in one route map, which
   * `nav.test.ts` would read as a typo.
   */
  platforms?: readonly NavPlatform[];
  /**
   * Only available when the current L2 has a textbook (SPEC-095 § "Initial L2
   * scope"). Set on `Tasks`, the textbook feature, so an L2 with no corpus does
   * not show an item that leads to an empty picker.
   */
  requiresTextbook?: boolean;
  /** Only available for Chinese (SPEC-119 § Non-goals) — grammar data is `zh` only. */
  requiresChinese?: boolean;
  /**
   * Only available when the L2 has Word List data (SPEC-126): HSK for
   * `zh`/`lzh`, CEFR bands for `WORD_LIST_BAND_L2S`.
   */
  requiresWordList?: boolean;
  /** Only available for L2s with a valid vocabulary placement test (SPEC-127). */
  requiresLevelTest?: boolean;
}

export interface NavGroup {
  label: NavGroupLabel;
  links: readonly NavLink[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Media',
    links: [
      // SPEC-146 — the language dashboard is the Media landing page on both
      // platforms.
      { key: 'title.dashboard', route: 'dashboard' },
      { key: 'title.explore', route: 'explore' },
      { key: 'title.live_tv', route: 'live-tv' },
      { key: 'title.tv_shows', route: 'tv-shows' },
      { key: 'title.channels', route: 'channels' },
      { key: 'title.local_media', route: 'local-media' },
    ],
  },
  {
    label: 'Reading',
    links: [
      { key: 'title.notes_reader', route: 'reader' },
      { key: 'title.web_reader', route: 'web-reader' },
      { key: 'title.epub_reader', route: 'epub' },
      { key: 'title.image_reader', route: 'image-reader' },
    ],
  },
  {
    // Order is the product order on both platforms.
    label: 'Study',
    links: [
      { key: 'title.dictionary', route: 'dictionary' },
      { key: 'title.grammar', route: 'grammar', requiresChinese: true },
      { key: 'title.word_list', route: 'word-list', requiresWordList: true },
      { key: 'title.level_test', route: 'level-test', requiresLevelTest: true },
      { key: 'title.learning_path', route: 'learning-path' },
      { key: 'title.study_time', route: 'study-time' },
      { key: 'title.review', route: 'review' },
      { key: 'title.tasks', route: 'tasks', requiresTextbook: true },
      { key: 'title.ai_chat', route: 'ai-chat' },
      { key: 'title.apps', route: 'apps' },
    ],
  },
];

/** A destination path per platform; `undefined` means the platform has no screen for it. */
export type NavRoutes = Partial<Record<NavRouteId, string>>;

/**
 * Where each route lives on each platform.
 *
 * Web paths are segments after `/{l1}/{l2}/` or absolute public paths.
 * Mobile paths are absolute expo-router hrefs including the tab groups, which is
 * why they cannot be derived from the web segments; the Apps destination is an HTTPS URL.
 *
 * Adding a link to `NAV_GROUPS` that no platform resolves fails
 * `nav.test.ts`, so a new item cannot ship half-wired.
 */
export const NAV_ROUTES: Record<NavPlatform, NavRoutes> = {
  web: {
    dashboard: 'dashboard',
    explore: 'explore',
    'live-tv': 'live-tv',
    'tv-shows': 'tv-shows',
    channels: 'channels',
    'local-media': 'local-media',
    reader: 'reader',
    'web-reader': 'web-reader',
    epub: 'epub',
    'image-reader': 'image-reader',
    dictionary: 'dictionary',
    grammar: 'grammar',
    'word-list': 'word-list',
    'level-test': 'level-test',
    'learning-path': 'learning-path',
    'study-time': 'study-time',
    review: 'review',
    tasks: 'tasks',
    'ai-chat': 'ai-chat',
    apps: '/get-apps',
  },
  mobile: {
    dashboard: '/(tabs)/(media)/dashboard',
    explore: '/(tabs)/(media)',
    'live-tv': '/(tabs)/(media)/live-tv',
    'tv-shows': '/(tabs)/(media)/tv-shows',
    channels: '/(tabs)/(media)/channels',
    'local-media': '/(tabs)/(media)/local-media',
    reader: '/(tabs)/(reading)',
    'web-reader': '/(tabs)/(reading)/web-reader',
    epub: '/(tabs)/(reading)/epub',
    'image-reader': '/(tabs)/(reading)/image-reader',
    dictionary: '/(tabs)/(vocab)',
    grammar: '/(tabs)/(vocab)/grammar',
    'word-list': '/(tabs)/(vocab)/word-list',
    'level-test': '/(tabs)/(vocab)/level-test',
    'learning-path': '/(tabs)/(vocab)/learning-path',
    'study-time': '/(tabs)/(vocab)/study-time',
    review: '/(tabs)/(vocab)/review',
    tasks: '/(tabs)/(vocab)/tasks',
    'ai-chat': '/(tabs)/(vocab)/ai-chat',
    apps: GET_APPS_URL,
  },
};

export interface NavLinkResolved {
  key: string;
  route: NavRouteId;
  /** The platform's path for this route. */
  href: string;
}

export interface NavGroupResolved {
  label: NavGroupLabel;
  links: NavLinkResolved[];
}

export interface NavQuery {
  l2: string;
  platform: NavPlatform;
  /**
   * `hasTextbookForL2(l2)` from `@langplayer/textbooks`. Passed in because
   * `packages/shared` must not depend on the textbook package; every caller
   * already imports it.
   */
  hasTextbook: boolean;
}

const BOTH: readonly NavPlatform[] = ['web', 'mobile'];

/**
 * The nav groups for one L2 on one platform, with gating applied and each link
 * resolved to that platform's path.
 */
export function navGroupsFor({ l2, platform, hasTextbook }: NavQuery): NavGroupResolved[] {
  const isChinese = baseLanguageCode(l2) === 'zh';
  const hasWordList = supportsWordList(l2);
  const routes = NAV_ROUTES[platform];

  return NAV_GROUPS.map((group) => ({
    label: group.label,
    links: group.links.reduce<NavLinkResolved[]>((links, link) => {
      if (!(link.platforms ?? BOTH).includes(platform)) return links;
      if (link.requiresTextbook && !hasTextbook) return links;
      if (link.requiresChinese && !isChinese) return links;
      if (link.requiresWordList && !hasWordList) return links;
      if (link.requiresLevelTest && !supportsLevelTest(l2)) return links;

      const href = routes[link.route];
      // Defensive: a platform that declares the item but has no path would
      // otherwise render a link to `undefined`. `nav.test.ts` fails first.
      if (!href) return links;

      links.push({ key: link.key, route: link.route, href });
      return links;
    }, []),
  }));
}

/** Resolve a web destination without prefixing a public site path. */
export function webNavHref(href: string, l1: string, l2: string): string {
  return href.startsWith('/') ? href : `/${l1}/${l2}/${href}`;
}
