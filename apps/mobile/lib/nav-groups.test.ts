import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { NAV_GROUPS, navGroupsFor } from '../components/layout/nav-groups';

/**
 * The Study nav must be identical on both mobile surfaces (SPEC-052 Phase 3).
 *
 * `NavBar` (≥768) and `HamburgerDrawer` (phones) each used to carry their own copy
 * of the nav groups. Word List (SPEC-126), Level Test (SPEC-127) and Learning Path
 * (SPEC-129) were added to the drawer only, so they never appeared on iPad until
 * the list moved into `nav-groups.ts`. These tests pin the gating rules and stop
 * a second copy reappearing on either surface.
 */

const studyKeys = (l2: string): string[] => {
  const study = navGroupsFor(l2).find((group) => group.label === 'Study');
  return (study?.links ?? []).map((link) => link.key);
};

describe('navGroupsFor', () => {
  it('gives French every Study item except the textbook-only Tasks', () => {
    // fr has CEFR word-list bands (WORD_LIST_BAND_L2S) but no textbook.
    expect(studyKeys('fr')).toEqual([
      'title.dictionary',
      'title.word_list',
      'title.level_test',
      'title.learning_path',
      'title.review',
      'title.ai_chat',
    ]);
  });

  it('offers Tasks only for an L2 that has a textbook', () => {
    expect(studyKeys('zh')).toContain('title.tasks');
    expect(studyKeys('fr')).not.toContain('title.tasks');
  });

  it('drops Word List and Level Test for an L2 with no word-list data', () => {
    const keys = studyKeys('sw');
    expect(keys).not.toContain('title.word_list');
    expect(keys).not.toContain('title.level_test');
    // The rest of Study is unconditional.
    expect(keys).toEqual([
      'title.dictionary',
      'title.learning_path',
      'title.review',
      'title.ai_chat',
    ]);
  });

  it('keeps Media and Reading intact for every L2', () => {
    const groups = navGroupsFor('fr').map((group) => group.label);
    expect(groups).toEqual(['Media', 'Reading', 'Study']);
    expect(NAV_GROUPS.map((group) => group.label)).toEqual(groups);
  });

  it('has no second copy of the link list on either surface', () => {
    for (const file of ['NavBar.tsx', 'HamburgerDrawer.tsx']) {
      const source = readFileSync(
        new URL(`../components/layout/${file}`, import.meta.url),
        'utf8',
      );
      expect(source).not.toMatch(/const NAV_GROUPS/);
      expect(source).toMatch(/from '\.\/nav-groups'/);
    }
  });
});
