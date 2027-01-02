/** SPEC-165. Closed intent vocabulary. No URLs, selectors, scripts or auth. Writes require the active guarded capability. */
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
export const previewRatings = ['again', 'hard', 'good', 'easy'] as const;
export type ReviewIntent =
  | { kind: 'preview' | 'rate'; rating: (typeof previewRatings)[number] }
  | { kind: 'historyMore' }
  | { kind: 'sentence'; feature: 'translate' | 'explain'; confirmedCost: true }
  | { kind: 'undo' }
  | { kind: 'resolve' }
  | { kind: 'token'; index: number }
  | { kind: 'sense'; key: string }
  | { kind: 'dismiss' | 'skip' | 'regenerate' | 'markCorrect' }
  | { kind: 'state' | 'start' | 'reveal' | 'next' }
  | { kind: 'mode'; mode: (typeof reviewModes)[number] }
  | { kind: 'speak'; part: 'target' | 'context' | 'stop' }
  | { kind: 'choice'; number: number; confirmed: true; responseTimeMs?: number }
  | { kind: 'answer'; text: string; responseTimeMs?: number }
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
    case 'rate':
    case 'preview':
      return size === 2 && previewRatings.includes(action.rating);
    case 'token':
      return (
        size === 2 && Number.isInteger(action.index) && action.index >= 0 && action.index < 100
      );
    case 'sense':
      return (
        size === 2 && typeof action.key === 'string' && !!action.key && action.key.length <= 512
      );
    case 'sentence':
      return (
        size === 3 &&
        action.confirmedCost === true &&
        ['translate', 'explain'].includes(action.feature)
      );
    case 'historyMore':
    case 'undo':
    case 'resolve':
    case 'skip':
    case 'regenerate':
    case 'markCorrect':
    case 'dismiss':
    case 'state':
    case 'start':
    case 'next':
    case 'reveal':
      return size === 1;
    case 'mode':
      return size === 2 && reviewModes.includes(action.mode);
    case 'tab':
      return size === 2 && reviewTabs.includes(action.tab);
    case 'speak':
      return size === 2 && ['target', 'context', 'stop'].includes(action.part);
    case 'choice':
      return action.confirmed === true && Number.isInteger(action.number) && action.number >= 1 && action.number <= 100 &&
        (size === 3 && action.responseTimeMs === undefined || size === 4 &&
          typeof action.responseTimeMs === 'number' && Number.isInteger(action.responseTimeMs) &&
          action.responseTimeMs >= 0 && action.responseTimeMs <= 1800000);
    case 'answer':
      return (
        (size === 2 && action.responseTimeMs === undefined || size === 3 && typeof action.responseTimeMs === 'number' && Number.isInteger(action.responseTimeMs) && action.responseTimeMs >= 0 && action.responseTimeMs <= 1800000) &&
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
