import { describe, expect, it } from 'vitest';
import {
  EXPLORE_FILTER_DEFAULTS,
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
    expect(normalizeExploreFilter({ profileLevelAtSelection: 3 }).profileLevelAtSelection).toBe(3);
    expect(normalizeExploreFilter({ profileLevelAtSelection: 0 }).profileLevelAtSelection).toBeNull();
    expect(normalizeExploreFilter({ profileLevelAtSelection: 9 }).profileLevelAtSelection).toBeNull();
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
    const explore = normalizeExploreFilter({ selection: 'kids', profileLevelAtSelection: 4 });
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
