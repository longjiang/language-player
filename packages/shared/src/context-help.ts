/** SPEC-162. Only known tasks have a shortcut. A URL parameter never chooses a file. */
export const HELP_ARTICLES = {
  dashboard: 'general/dashboard',
  explore: 'media/explore',
  channels: 'media/channels',
  channel: 'media/channels',
  'my-channels': 'media/channels',
  'live-tv': 'media/live-tv',
  'tv-shows': 'media/tv-shows',
  'local-media': 'media/local-media',
  search: 'media/search',
  watch: 'media/video-player',
  'watch-history': 'media/watch-history',
  'liked-videos': 'media/playlists',
  playlists: 'media/playlists',
  reader: 'reading/reader',
  'web-reader': 'reading/web-reader',
  'image-reader': 'reading/image-reader',
  epub: 'reading/epub',
  dictionary: 'vocab/dictionary',
  word: 'vocab/dictionary',
  grammar: 'vocab/grammar',
  'word-list': 'vocab/word-list',
  'level-test': 'vocab/level-test',
  'learning-path': 'vocab/learning-path',
  'study-time': 'vocab/study-time',
  'saved-words': 'vocab/saved-words',
  'saved-source': 'vocab/saved-words',
  review: 'vocab/review',
  tasks: 'vocab/tasks',
  'ai-chat': 'vocab/ai-chat',
  profile: 'account/profile',
  'level-setup': 'account/profile',
  'delete-account': 'account/profile',
  'offline-dictionaries': 'account/settings',
  'go-pro': 'account/subscription',
  'go-pro-error': 'account/subscription',
  'go-pro-success': 'account/subscription',
  'language-select': 'general/language-switcher',
  'select-language': 'general/language-switcher',
  login: 'account/login',
  'forgot-password': 'account/login',
  'password-reset': 'account/login',
  register: 'account/registration',
  'auth/confirm': 'account/registration',
  'auth/verified': 'account/registration',
  'verify-email': 'account/registration',
  'get-apps': 'getting-started',
} as const;

export type HelpArticle = typeof HELP_ARTICLES[keyof typeof HELP_ARTICLES]
  | 'general/settings' | 'vocab/popup-dictionary' | 'media/subs-search'
  | 'vocab/subs-search' | 'reading/read-aloud';

export function settingsHelp(category: string | null): HelpArticle {
  switch (category) {
    case 'network': case 'sync': case 'offline': return 'account/settings';
    case 'search': return 'media/subs-search';
    case 'dashboard': return 'general/dashboard';
    default: return 'general/settings';
  }
}

/** Web supplies the path after the language pair. Expo supplies its file segments.
 * Group indexes have identical pathnames on native, so retain their group names. */
export function contextHelp(segments: readonly string[]): HelpArticle | undefined {
  const native = segments[0] === '(tabs)';
  let route = native ? segments[2] : segments[0];
  if (native && (!route || route === 'index')) {
    switch (segments[1]) {
      case '(media)': route = 'explore'; break;
      case '(reading)': route = 'reader'; break;
      case '(vocab)': route = 'dictionary'; break;
      case '(me)': route = 'profile'; break;
    }
  }
  if (route === 'auth') route = `auth/${segments[1]}`;
  return route && Object.hasOwn(HELP_ARTICLES, route)
    ? HELP_ARTICLES[route as keyof typeof HELP_ARTICLES] : undefined;
}

/** Keep every existing translation. A missing guide uses the resolved English
 * article, never raw Markdown with untranslated key references. */
export function guidesWithFallback<T>(localized: readonly T[], english: readonly T[], id: (item: T) => string): T[] {
  const present = new Set(localized.map(id));
  return [...localized, ...english.filter(item => !present.has(id(item)))];
}
