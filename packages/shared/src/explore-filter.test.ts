import { describe, expect, it } from 'vitest';
import {
  EXPLORE_FILTER_DEFAULTS,
  exploreFeedFilters,
  filterChannels,
  hasContentFilters,
  isExcludeMusicOverridden,
  needsProfileLevelResync,
  normalizeExploreFilter,
  resolveExploreSelection,
  selectionForLevel,
  withExploreSelection,
} from './explore-filter';

/**
 * SPEC-004 — the Explore/Media filter bar is a per-L2 preference stored in
 * `settings_v2` (`l2[code].content.explore`). `null` = never chosen (fall back
 * to the profile level); a chosen pill is re-synced when the profile level
 * changes.
 */
describe('normalizeExploreFilter', () => {
  it('returns the defaults for a missing entry', () => {
    expect(normalizeExploreFilter(undefined)).toEqual(EXPLORE_FILTER_DEFAULTS);
    expect(normalizeExploreFilter(null)).toEqual(EXPLORE_FILTER_DEFAULTS);
  });

  it('keeps every valid selection', () => {
    expect(normalizeExploreFilter({ selection: 0 }).selection).toBe(0);
    expect(normalizeExploreFilter({ selection: 4 }).selection).toBe(4);
    expect(normalizeExploreFilter({ selection: 7 }).selection).toBe(7);
    expect(normalizeExploreFilter({ selection: 'kids' }).selection).toBe('kids');
  });

  it('rejects out-of-range and malformed selections instead of trusting them', () => {
    expect(normalizeExploreFilter({ selection: 8 as never }).selection).toBeNull();
    expect(normalizeExploreFilter({ selection: -1 as never }).selection).toBeNull();
    expect(normalizeExploreFilter({ selection: 2.5 as never }).selection).toBeNull();
    expect(normalizeExploreFilter({ selection: 'all' as never }).selection).toBeNull();
  });

  it('coerces excludeMusic to a boolean and validates the stamped profile level', () => {
    expect(normalizeExploreFilter({ excludeMusic: true }).excludeMusic).toBe(true);
    expect(normalizeExploreFilter({ excludeMusic: 'yes' as never }).excludeMusic).toBe(false);
    expect(normalizeExploreFilter({ levelAtSelection: 3 }).levelAtSelection).toBe(3);
    expect(normalizeExploreFilter({ levelAtSelection: 0 }).levelAtSelection).toBeNull();
    expect(normalizeExploreFilter({ levelAtSelection: 9 }).levelAtSelection).toBeNull();
  });

  it('reads the old profileLevelAtSelection field and writes only the safe name', () => {
    const migrated = normalizeExploreFilter({ profileLevelAtSelection: 4 });
    expect(migrated.levelAtSelection).toBe(4);
    expect(migrated).not.toHaveProperty('profileLevelAtSelection');
    expect(JSON.stringify(migrated)).not.toContain('profileLevelAtSelection');
  });
});

describe('resolveExploreSelection', () => {
  it('falls back to the profile level when the learner never chose', () => {
    expect(resolveExploreSelection(null, 4)).toEqual({ level: 4, kids: false });
    expect(resolveExploreSelection(null, undefined)).toEqual({ level: undefined, kids: false });
  });

  it('maps All (0) to an unfiltered feed', () => {
    expect(resolveExploreSelection(0, 4)).toEqual({ level: undefined, kids: false });
  });

  it('maps a level pill to that level', () => {
    expect(resolveExploreSelection(2, 4)).toEqual({ level: 2, kids: false });
  });

  it('maps the Kids pill to kids mode with no level', () => {
    expect(resolveExploreSelection('kids', 4)).toEqual({ level: undefined, kids: true });
  });
});

describe('selectionForLevel', () => {
  it('turns an absent profile level into All', () => {
    expect(selectionForLevel(undefined)).toBe(0);
    expect(selectionForLevel(5)).toBe(5);
  });
});

describe('profile-level re-sync', () => {
  it('does not re-sync when the learner never made a choice', () => {
    const explore = normalizeExploreFilter({});
    expect(needsProfileLevelResync(explore, 4)).toBe(false);
  });

  it('does not re-sync Kids mode away', () => {
    const explore = normalizeExploreFilter({ selection: 'kids', levelAtSelection: 4 });
    expect(needsProfileLevelResync(explore, 5)).toBe(false);
  });

  it('re-syncs a chosen level/All when the profile level changed since the choice', () => {
    const picked = withExploreSelection(normalizeExploreFilter({}), 2, 4);
    expect(needsProfileLevelResync(picked, 4)).toBe(false);
    expect(needsProfileLevelResync(picked, 5)).toBe(true);

    const all = withExploreSelection(normalizeExploreFilter({}), selectionForLevel(undefined), 4);
    expect(needsProfileLevelResync(all, 5)).toBe(true);
  });

  it('does not re-sync when no profile level is known (yet)', () => {
    const picked = withExploreSelection(normalizeExploreFilter({}), 2, undefined);
    expect(needsProfileLevelResync(picked, undefined)).toBe(false);
  });
});

/**
 * SPEC-140 — the Category and Locale filters behind the "Filters" toggle.
 *
 * They are persisted in the same `content.explore` blob, and a selected
 * category is authoritative: it disables (but never erases) the exclude-music
 * preference and replaces the coarse music/discovery mode in the request.
 */
describe('SPEC-140 category and locale filters', () => {
  it('defaults to All categories and All locales', () => {
    expect(EXPLORE_FILTER_DEFAULTS.category).toBeNull();
    expect(EXPLORE_FILTER_DEFAULTS.locale).toBeNull();
  });

  it('keeps a valid category id and locale tag', () => {
    const filter = normalizeExploreFilter({ category: 27, locale: 'es-419' });
    expect(filter.category).toBe(27);
    expect(filter.locale).toBe('es-419');
  });

  it('trims a locale tag', () => {
    expect(normalizeExploreFilter({ locale: '  pt-BR  ' }).locale).toBe('pt-BR');
  });

  it('rejects malformed categories and locales instead of trusting them', () => {
    expect(normalizeExploreFilter({ category: 0 }).category).toBeNull();
    expect(normalizeExploreFilter({ category: -3 }).category).toBeNull();
    expect(normalizeExploreFilter({ category: 2.5 }).category).toBeNull();
    expect(normalizeExploreFilter({ category: '27' as never }).category).toBeNull();
    expect(normalizeExploreFilter({ locale: '' }).locale).toBeNull();
    expect(normalizeExploreFilter({ locale: 'es; drop table' }).locale).toBeNull();
    expect(normalizeExploreFilter({ locale: 42 as never }).locale).toBeNull();
  });

  it('does not clear the stored exclude-music value when a category is set', () => {
    const filter = normalizeExploreFilter({ category: 27, excludeMusic: true });
    expect(filter.category).toBe(27);
    // The switch is disabled in the UI but its value survives, so clearing the
    // category restores the learner's previous choice.
    expect(filter.excludeMusic).toBe(true);
  });
});

describe('exploreFeedFilters', () => {
  it('passes the unfiltered request through unchanged', () => {
    expect(exploreFeedFilters(normalizeExploreFilter({ excludeMusic: true }))).toEqual({
      category: undefined,
      locale: undefined,
      excludeMusic: true,
    });
  });

  it('omits the discovery mode while a category is selected', () => {
    const filter = normalizeExploreFilter({ category: 27, excludeMusic: true });
    expect(exploreFeedFilters(filter)).toEqual({
      category: 27,
      locale: undefined,
      excludeMusic: false,
    });
  });

  it('sends the locale alongside the category', () => {
    const filter = normalizeExploreFilter({ category: 27, locale: 'es-419' });
    expect(exploreFeedFilters(filter)).toEqual({
      category: 27,
      locale: 'es-419',
      excludeMusic: false,
    });
  });

  it('keeps exclude-music when only a locale is selected', () => {
    const filter = normalizeExploreFilter({ locale: 'es-419', excludeMusic: true });
    expect(exploreFeedFilters(filter)).toEqual({
      category: undefined,
      locale: 'es-419',
      excludeMusic: true,
    });
  });
});

describe('filter state helpers', () => {
  it('reports when the exclude-music switch is overridden', () => {
    expect(isExcludeMusicOverridden(normalizeExploreFilter({}))).toBe(false);
    expect(isExcludeMusicOverridden(normalizeExploreFilter({ category: 10 }))).toBe(true);
  });

  it('reports whether any SPEC-140 filter narrows the feed', () => {
    expect(hasContentFilters(normalizeExploreFilter({}))).toBe(false);
    expect(hasContentFilters(normalizeExploreFilter({ category: 10 }))).toBe(true);
    expect(hasContentFilters(normalizeExploreFilter({ locale: 'es' }))).toBe(true);
  });
});

it('matches partial channel titles within both filters and restores untitled rows on clear', () => {
  const rows = [
    { title: 'CBS News', category: 1, locale: 'en-US' },
    { title: 'CBS Sports', category: 2, locale: 'en-US' },
    { title: 'ABC News', category: 1, locale: 'en-AU' },
    { title: null, category: 1, locale: 'en-US' },
  ];
  expect(filterChannels(rows, '  bS ', null, null)).toEqual(rows.slice(0, 2));
  expect(filterChannels(rows, 'news', 1, 'en-US')).toEqual([rows[0]]);
  expect(filterChannels(rows, 'sports', 1, null)).toEqual([]);
  expect(filterChannels(rows, ' ', 1, 'en-US')).toEqual([rows[0], rows[3]]);
});
