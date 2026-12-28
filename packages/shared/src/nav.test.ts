import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, NAV_ROUTES, navGroupsFor, webNavHref, type NavPlatform } from './nav';

/**
 * The nav registry (ADR-0060) must stay complete for both platforms.
 *
 * The regression it replaces: Word List, Level Test and Learning Path were added
 * to the phone drawer only, so iPads never showed them — the two mobile surfaces
 * each had their own copy of the list and only one was updated.
 */

const studyKeys = (l2: string, platform: NavPlatform, hasTextbook = false): string[] => {
  const study = navGroupsFor({ l2, platform, hasTextbook }).find((g) => g.label === 'Study');
  return (study?.links ?? []).map((link) => link.key);
};

const hrefs = (l2: string, platform: NavPlatform, hasTextbook = false): Record<string, string> =>
  Object.fromEntries(
    navGroupsFor({ l2, platform, hasTextbook })
      .flatMap((group) => group.links)
      .map((link) => [link.route, link.href]),
  );

describe('NAV_GROUPS', () => {
  it('is the only copy of the list (no per-platform duplicates to drift)', () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual(['Media', 'Reading', 'Study']);
    // Same order of routes for every platform — only gating differs.
    for (const group of NAV_GROUPS) {
      expect(group.links.length).toBeGreaterThan(0);
    }
  });

  it('resolves every declared link on every platform that offers it', () => {
    // This is the guard for "added a menu item, forgot a route map".
    for (const group of NAV_GROUPS) {
      for (const link of group.links) {
        for (const platform of link.platforms ?? (['web', 'mobile'] as const)) {
          expect(
            NAV_ROUTES[platform][link.route],
            `${group.label} → ${link.route} has no ${platform} route`,
          ).toBeTruthy();
        }
      }
    }
  });

  it('resolves grammar on both platforms', () => {
    // SPEC-119 § Mobile port gave mobile the browser and the detail route, so
    // the item is no longer platform-restricted (ADR-0060 keeps the path map
    // complete for both apps).
    const grammar = NAV_GROUPS.flatMap((g) => g.links).find((link) => link.route === 'grammar');
    expect(grammar?.platforms).toBeUndefined();
    expect(NAV_ROUTES.web.grammar).toBe('grammar');
    expect(NAV_ROUTES.mobile.grammar).toBe('/(tabs)/(vocab)/grammar');
  });
});

describe('navGroupsFor', () => {
  it('gives French every Study item except Tasks and Grammar', () => {
    // fr has CEFR word-list bands but no textbook and no grammar corpus.
    expect(studyKeys('fr', 'web')).toEqual([
      'title.dictionary',
      'title.word_list',
      'title.level_test',
      'title.learning_path',
      'title.study_time',
      'title.review',
      'title.ai_chat',
      'title.apps',
    ]);
  });

  it('adds Tasks and Grammar for Chinese', () => {
    expect(studyKeys('zh', 'web', true)).toEqual([
      'title.dictionary',
      'title.grammar',
      'title.word_list',
      'title.level_test',
      'title.learning_path',
      'title.study_time',
      'title.review',
      'title.tasks',
      'title.ai_chat',
      'title.apps',
    ]);
  });

  it('offers Grammar on mobile for Chinese (SPEC-119 § Mobile port)', () => {
    expect(studyKeys('zh', 'mobile', true)).toContain('title.grammar');
    // Everything else Chinese gets is still there.
    expect(studyKeys('zh', 'mobile', true)).toContain('title.tasks');
    // And still nothing for a non-Chinese L2: grammar data is `zh` only.
    expect(studyKeys('fr', 'mobile', true)).not.toContain('title.grammar');
  });

  it('drops Word List and Level Test for an L2 with no word-list data', () => {
    expect(studyKeys('sw', 'mobile')).toEqual([
      'title.dictionary',
      'title.learning_path',
      'title.study_time',
      'title.review',
      'title.ai_chat',
      'title.apps',
    ]);
  });

  it.each(['ar', 'bg', 'bn', 'ca', 'cs', 'da', 'el', 'fa', 'fi', 'he', 'hu', 'id', 'is', 'lt', 'lv', 'mk', 'ms', 'nb', 'nl', 'no', 'pl', 'ro', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'])('offers Word List and Level Test for rolled-out %s on both platforms', (l2) => {
    for (const platform of ['web', 'mobile'] as const) {
      expect(studyKeys(l2, platform)).toContain('title.word_list');
      expect(studyKeys(l2, platform)).toContain('title.level_test');
      expect(studyKeys(l2, platform)).not.toContain('title.grammar');
    }
  });

  it('keeps Literary Chinese Word List and omits its Level Test on both platforms', () => {
    for (const platform of ['web', 'mobile'] as const) {
      expect(studyKeys('lzh', platform)).toContain('title.word_list');
      expect(studyKeys('lzh', platform)).not.toContain('title.level_test');
      expect(studyKeys('zh', platform)).toContain('title.level_test');
    }
  });

  it('hides Tasks unless the L2 has a textbook', () => {
    expect(studyKeys('zh', 'mobile', false)).not.toContain('title.tasks');
  });

  it('resolves each platform to its own paths', () => {
    const web = hrefs('fr', 'web');
    const mobile = hrefs('fr', 'mobile');

    expect(web.dictionary).toBe('dictionary');
    expect(mobile.dictionary).toBe('/(tabs)/(vocab)');
    // Web adds the /{l1}/{l2}/ prefix itself, so its hrefs are bare segments.
    expect(Object.values(web).filter((href) => href !== '/get-apps').every((href) => !href.startsWith('/'))).toBe(true);
    expect(web.apps).toBe('/get-apps');
    expect(webNavHref(web.apps!, 'en', 'fr')).toBe('/get-apps');
    expect(webNavHref(web.dictionary!, 'en', 'fr')).toBe('/en/fr/dictionary');
    expect(mobile.apps).toBe('https://languageplayer.io/get-apps');
    expect(Object.values(mobile).filter((href) => href !== mobile.apps).every((href) => href.startsWith('/(tabs)/'))).toBe(true);
  });

  it('keeps Media and Reading identical across platforms and languages', () => {
    for (const l2 of ['fr', 'zh', 'sw']) {
      const routes = (platform: NavPlatform) =>
        navGroupsFor({ l2, platform, hasTextbook: false })
          .filter((group) => group.label !== 'Study')
          .flatMap((group) => group.links.map((link) => link.route))
      expect(routes('web')).toEqual(routes('mobile'));
    }
  });

  it('puts Dashboard first in Media on both platforms (SPEC-146)', () => {
    const media = navGroupsFor({ l2: 'es', platform: 'web', hasTextbook: false })
      .find((group) => group.label === 'Media')!;
    expect(media.links[0]).toMatchObject({
      key: 'title.dashboard',
      route: 'dashboard',
      href: 'dashboard',
    });
    expect(media.links.slice(1).map((link) => link.route)).toEqual([
      'explore',
      'live-tv',
      'tv-shows',
      'channels',
      'local-media',
    ]);

    const mobile = navGroupsFor({ l2: 'es', platform: 'mobile', hasTextbook: false })
      .find((group) => group.label === 'Media')!;
    expect(mobile.links[0]).toMatchObject({
      key: 'title.dashboard',
      route: 'dashboard',
      href: '/(tabs)/(media)/dashboard',
    });
    expect(mobile.links.slice(1).map((link) => link.route)).toEqual([
      'explore',
      'live-tv',
      'tv-shows',
      'channels',
      'local-media',
    ]);
  });
});
