import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Both mobile nav surfaces must render the shared registry (ADR-0060).
 *
 * Word List, Level Test and Learning Path once lived in the phone drawer only,
 * because `NavBar` (the ≥768 tablet nav) carried its own copy of the list. This
 * asserts neither surface grows one again — the items, the gating and the paths
 * belong to `@langplayer/shared`.
 */

const source = (file: string): string =>
  readFileSync(new URL(`../components/layout/${file}`, import.meta.url), 'utf8');

describe('mobile nav surfaces', () => {
  for (const file of ['NavBar.tsx', 'HamburgerDrawer.tsx']) {
    it(`${file} reads the shared registry instead of defining its own list`, () => {
      const src = source(file);
      expect(src).toMatch(/navGroupsFor[\s\S]*from '@langplayer\/shared'/);
      expect(src).not.toMatch(/const NAV_GROUPS/);
      expect(src).not.toMatch(/function navGroupsFor/);
    });

    it(`${file} only maps icons, keyed by the shared route id`, () => {
      const src = source(file);
      expect(file === 'NavBar.tsx' ? source('nav-symbols.ts') : src).toMatch(/NavRouteId/);
      expect(src).toMatch(/link\.route/);
    });
  }
});
