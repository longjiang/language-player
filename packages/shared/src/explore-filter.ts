/**
 * Explore / Media feed filters (SPEC-004, SPEC-140).
 *
 * The Media page (`apps/web` `/[l1]/[l2]/explore`, `apps/mobile` `(media)`)
 * has one mutually-exclusive pill group (All / a proficiency level / Kids),
 * one toggle below it (Exclude music & entertainment), and — behind a
 * "Filters" toggle — a category menu and a locale menu (SPEC-140). All of it
 * used to live in component state and reset on every mount; it is now a
 * per-L2 preference stored in the synced `settings_v2` blob
 * (`l2[code].content.explore`, ARCH-011) so it survives navigation,
 * reload/launch and follows the account across web + mobile.
 *
 * Two rules keep the saved filter from freezing the page:
 *
 * 1. `selection: null` means the learner has never chosen — the page falls
 *    back to the profile level (the pre-existing "seeded from saved level"
 *    behavior), so an untouched filter keeps following the profile.
 * 2. Once a pill HAS been chosen, `levelAtSelection` records which
 *    profile level was current at that moment. When the profile level later
 *    changes, the page writes the new level back into `selection` so the level
 *    filter keeps matching the profile (the behavior requested for both apps).
 *    Kids mode is an independent browsing mode and is left alone by that
 *    re-sync.
 */

/**
 * A selectable content pill: `0` = All, `1`–`7` = proficiency level,
 * `'kids'` = Kids (all levels, recommended kids videos).
 */
export type ExplorePillSelection = number | 'kids';

/** Persisted selection: a pill, or `null` when the learner never chose one. */
export type ExploreSelection = ExplorePillSelection | null;

/** Per-L2 Explore/Media feed filter preference. */
export interface ExploreFilterSettings {
  /** Active content pill. `null` = never chosen → seed from the profile level. */
  selection: ExploreSelection;
  /** Discovery feed: hide music & entertainment (`category_mode=discovery`).
   *  Has no effect while `category` is set — see `exploreFeedFilters`. */
  excludeMusic: boolean;
  /**
   * Selected YouTube category id (SPEC-140). `null` = All categories.
   *
   * `excludeMusic` is left exactly as the learner set it while a category is
   * selected: the toggle is disabled in the UI but its stored value must
   * survive, so clearing the category restores the previous behavior instead
   * of silently flipping the switch.
   */
  category: number | null;
  /**
   * Selected locale tag (SPEC-140), matched exactly against the videos'
   * `locale` (`es` ≠ `es-419`). `null` = All locales.
   */
  locale: string | null;
  /**
   * The profile level that was current when `selection` was last written by the
   * learner. Used to detect a later profile-level change and re-sync
   * `selection` to it (see `needsProfileLevelResync`). `null` = no profile
   * level was known at that time.
   */
  levelAtSelection: number | null;
}

/**
 * The field was called `profileLevelAtSelection` until 2026-12-17. The old
 * name made ModSecurity's `.profile` file-access rule reject every settings
 * payload that carried two or more language profiles (HTTP 418 before Flask),
 * so old values are still read here while the normalised object (and every
 * write path) uses the new name.
 */
export type StoredExploreFilter = Partial<ExploreFilterSettings> & {
  profileLevelAtSelection?: unknown;
};

export const EXPLORE_FILTER_DEFAULTS: ExploreFilterSettings = {
  selection: null,
  excludeMusic: false,
  category: null,
  locale: null,
  levelAtSelection: null,
};

/**
 * Locale tags are BCP-47-ish (`es`, `es-419`, `pt-BR`, `zh-Hant`). The backend
 * validates the same shape; a corrupt stored value must degrade to "All
 * locales" rather than be sent to the API.
 */
const LOCALE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;

/** True for a valid proficiency level on the app's 1–7 scale. */
function isLevel(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;
}

/** True for a usable YouTube category id (small positive integer). */
function isCategory(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value < 10000
  );
}

/**
 * Coerce a stored/cloud value into a complete, valid filter — the same
 * defensive read path as `normalizeL2Settings` uses for the rest of the blob.
 * Anything unrecognized falls back to "never chosen"/off so a corrupt entry
 * can never leave the page with an invalid pill or a crashed feed.
 */
export function normalizeExploreFilter(
  raw: StoredExploreFilter | null | undefined,
): ExploreFilterSettings {
  const selection = raw?.selection;
  const selectedLevel = raw?.levelAtSelection !== undefined
    ? raw.levelAtSelection
    : raw?.profileLevelAtSelection;
  return {
    selection:
      selection === 'kids'
        ? 'kids'
        : typeof selection === 'number' && Number.isInteger(selection) && selection >= 0 && selection <= 7
          ? selection
          : null,
    excludeMusic: raw?.excludeMusic === true,
    category: isCategory(raw?.category) ? raw!.category! : null,
    locale:
      typeof raw?.locale === 'string' && LOCALE_PATTERN.test(raw.locale.trim())
        ? raw.locale.trim()
        : null,
    levelAtSelection: isLevel(selectedLevel) ? selectedLevel : null,
  };
}

/**
 * The feed request implied by the saved filters.
 *
 * A selected category is **authoritative**: the coarse music/discovery switch
 * is disabled in the UI and its value must not reach the API, otherwise
 * "Music" + "Exclude music & entertainment" would ask for a guaranteed-empty
 * feed. Everything else is passed through unchanged.
 *
 * Both apps build the feed request through this helper so the rule cannot
 * drift between web and mobile.
 */
export function exploreFeedFilters(explore: ExploreFilterSettings): {
  category?: number;
  locale?: string;
  excludeMusic: boolean;
} {
  return {
    category: explore.category ?? undefined,
    locale: explore.locale ?? undefined,
    // The category filter replaces the coarse switch while it is active.
    excludeMusic: explore.category != null ? false : explore.excludeMusic,
  };
}

/** True while a selected category makes the exclude-music switch a no-op. */
export function isExcludeMusicOverridden(
  explore: ExploreFilterSettings,
): boolean {
  return explore.category != null;
}

/**
 * Categories and locales present in one language's catalog (SPEC-140).
 *
 * `GET /videos/facets` returns them most-common-first; the explore filter
 * menus render them in that order and fall back to "All" when the list is
 * empty (e.g. the facets request failed).
 */
export interface ContentFacets {
  categories: number[];
  locales: string[];
}

/** An empty facet set — the safe value while loading or after a failure. */
export const EMPTY_CONTENT_FACETS: ContentFacets = { categories: [], locales: [] };

/** Whether a SPEC-140 filter is narrowing the feed (drives the empty state). */
export function hasContentFilters(explore: ExploreFilterSettings): boolean {
  return explore.category != null || explore.locale != null;
}

/** The selection a level maps to (an absent level means "All"). */
export function selectionForLevel(level: number | undefined): ExplorePillSelection {
  return level ?? 0;
}

/** Resolve the saved selection into what the feed requests right now. */
export function resolveExploreSelection(
  selection: ExploreSelection,
  profileLevel: number | undefined,
): { level: number | undefined; kids: boolean } {
  if (selection === 'kids') return { level: undefined, kids: true };
  // Never chosen: follow the profile level (pre-existing seeding behavior).
  if (selection === null) return { level: profileLevel, kids: false };
  return { level: selection === 0 ? undefined : selection, kids: false };
}

/** Record a learner's pill choice, stamping the profile level it was made against. */
export function withExploreSelection(
  explore: ExploreFilterSettings,
  selection: ExplorePillSelection,
  profileLevel: number | undefined,
): ExploreFilterSettings {
  return {
    ...explore,
    selection,
    levelAtSelection: profileLevel ?? null,
  };
}

/**
 * Whether the profile level changed since the learner last chose a pill, so the
 * level selection must be re-synced to it.
 *
 * Skipped when the learner never chose (the profile fallback already follows),
 * or when Kids is active — Kids is a separate browsing mode showing all levels,
 * so a profile-level change must not kick the learner out of it.
 */
export function needsProfileLevelResync(
  explore: ExploreFilterSettings,
  profileLevel: number | undefined,
): boolean {
  if (profileLevel === undefined) return false;
  if (explore.selection === null || explore.selection === 'kids') return false;
  return explore.levelAtSelection !== profileLevel;
}

/** SPEC-140 — match directory titles within the selected category and locale. */
export function filterChannels<T extends {
  title?: string | null;
  category?: number | null;
  locale?: string | null;
}>(channels: readonly T[], title: string, category: number | null, locale: string | null): T[] {
  const query = title.trim().toLowerCase();
  return channels.filter((channel) =>
    (category == null || channel.category === category) &&
    (locale == null || channel.locale === locale) &&
    (!query || channel.title?.toLowerCase().includes(query)),
  );
}
