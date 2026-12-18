/**
 * Pure mobile navigation decisions for SPEC-146 entry points.
 *
 * Mirrors web's `pickRedirectTarget` list of "universal pages" (pages that
 * make sense for any language pair, so switching language keeps you there)
 * against the mobile expo-router tab structure. Content pages (a video, a
 * word entry, a reader article) fall back to the dashboard for the new pair.
 *
 * `segments` is what expo-router's `useSegments()` returns, including group
 * folders: e.g. `['(tabs)', '(media)', 'dashboard']`.
 */

/** Strip expo-router group segments like `(tabs)` from a segment list. */
export function mobileRouteSlugs(segments: readonly string[]): string[] {
  return segments.filter((segment) => segment && !(segment.startsWith('(') && segment.endsWith(')')));
}

/**
 * The expo-router path to stay on after an L2 change, or null when the current
 * page is content-bound and the switcher must land on the dashboard.
 * A tab group's bare index (`(media)` → Explore, `(vocab)` → Dictionary,
 * `(me)` → Profile) is universal; a nested detail route (watch/abc, word/…,
 * ai-chat/<id>, reading article) is not.
 */
export function mobileRedirectTarget(segments: readonly string[]): string | null {
  const groups = segments.filter((s) => s.startsWith('(') && s.endsWith(')'));
  const slugs = mobileRouteSlugs(segments);

  // Tab group index: no non-group segment after the group list.
  if (slugs.length === 0) {
    if (groups.includes('(media)')) return 'explore';
    if (groups.includes('(vocab)')) return '/(tabs)/(vocab)';
    if (groups.includes('(me)')) return '/(tabs)/(me)';
    return null;
  }

  const first = slugs[0]!;
  if (first === 'dashboard') return '/(tabs)/(media)/dashboard';
  if (first === 'explore') return '/(tabs)/(media)';

  // The group's own index file lives one level down (`(media)/index` is group
  // index already handled above); tab-level files are directly under groups.
  if (first === 'settings') return '/(tabs)/(me)/settings';
  if (first === 'profile') return '/(tabs)/(me)/profile';
  if (first === 'saved-words') return '/(tabs)/(vocab)/saved-words';
  if (first === 'review') return '/(tabs)/(vocab)/review';
  if (first === 'level-test') return '/(tabs)/(vocab)/level-test';
  if (first === 'word-list') return '/(tabs)/(vocab)/word-list';
  if (first === 'learning-path') return '/(tabs)/(vocab)/learning-path';
  if (first === 'live-tv') return '/(tabs)/(media)/live-tv';
  if (first === 'watch-history') return '/(tabs)/(media)/watch-history';
  if (first === 'channels') return '/(tabs)/(media)/channels';
  if (first === 'tv-shows') {
    // The directory is universal; a single show's detail is content-bound.
    return slugs.length === 1 ? '/(tabs)/(media)/tv-shows' : null;
  }
  if (first === 'search') return '/(tabs)/(media)/search';
  if (first === 'playlists') {
    return slugs.length === 1 ? '/(tabs)/(me)/playlists' : null;
  }
  if (first === 'liked-videos') return '/(tabs)/(me)/liked-videos';
  if (first === 'ai-chat') {
    // History list stays; a conversation or the new-chat form belongs to the pair.
    return slugs.length === 1 ? '/(tabs)/(vocab)/ai-chat' : null;
  }
  // Dictionary entry, video, reader article, notes with noteId, etc. — the
  // content is language-specific, so fall back to the dashboard.
  return null;
}
