/** SPEC-165. Closed intent vocabulary. No URLs, selectors, scripts, auth or writes. */
export const reviewModes = ['mixed', 'recall', 'choose', 'spell', 'scrabble'] as const;
export const reviewTabs = ['word', 'examples', 'corpus', 'inflections', 'external'] as const;
export const corpusTabs = ['examples', 'collocations', 'related', 'mistakes'] as const;
export const videoFilters = ['all', 'tvShows', 'entertainment', 'other'] as const;
export const videoSorts = [
  'views',
  'likes',
  'date',
  'length',
  'leftContext',
  'rightContext',
] as const;
export const playbackActions = ['play', 'pause', 'replay', 'close'] as const;
export type ReviewIntent =
  | { kind: 'state' | 'start' | 'reveal' | 'next' }
  | { kind: 'mode'; mode: (typeof reviewModes)[number] }
  | { kind: 'answer'; text: string }
  | { kind: 'tab'; tab: (typeof reviewTabs)[number] }
  | { kind: 'corpus'; section: (typeof corpusTabs)[number] }
  | {
      kind: 'filter';
      filter: (typeof videoFilters)[number];
      sort: (typeof videoSorts)[number];
      forms: boolean;
    }
  | { kind: 'video'; video: string }
  | { kind: 'media'; action: (typeof playbackActions)[number] }
  | { kind: 'seek'; offset: number };
export type ReviewCommand = {
  type: 'command';
  version: 1;
  sequence: number;
  request: string;
  revision: string;
  intent: ReviewIntent;
};
export type ReviewResponse = {
  type: 'ack';
  version: 1;
  sequence: number;
  request: string;
  ok: boolean;
  revision: string;
  state: Record<string, unknown>;
};

export function validIntent(action: ReviewIntent): boolean {
  const size = Object.keys(action).length;
  switch (action.kind) {
    case 'state':
    case 'start':
    case 'next':
    case 'reveal':
      return size === 1;
    case 'mode':
      return size === 2 && reviewModes.includes(action.mode);
    case 'tab':
      return size === 2 && reviewTabs.includes(action.tab);
    case 'answer':
      return (
        size === 2 &&
        typeof action.text === 'string' &&
        !!action.text.trim() &&
        action.text.length <= 500
      );
    case 'corpus':
      return size === 2 && corpusTabs.includes(action.section);
    case 'filter':
      return (
        size === 4 &&
        videoFilters.includes(action.filter) &&
        videoSorts.includes(action.sort) &&
        typeof action.forms === 'boolean'
      );
    case 'video':
      return size === 2 && typeof action.video === 'string' && /^[\w-]{11}$/.test(action.video);
    case 'media':
      return size === 2 && playbackActions.includes(action.action);
    case 'seek':
      return size === 2 && Number.isFinite(action.offset) && action.offset >= 0;
    default:
      return false;
  }
}
