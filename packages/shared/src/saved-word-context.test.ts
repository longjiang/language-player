import { describe, expect, it } from 'vitest';
import { resolveSavedWordSource } from './saved-word-context';
import type { SavedWordContext } from './types';

const base: SavedWordContext = { form: 'pépita', text: 'Ce genre de pépita, ça part très vite.' };

describe('resolveSavedWordSource (SPEC-066 §Card front)', () => {
  // Regression: the Chrome extension saves a Netflix word with a video title
  // and NO youtube_id (extractYoutubeId returns undefined for netflix.com).
  // Web rendered `Netflix · <date>`; mobile required BOTH fields and dropped
  // the title, showing only the date. Attribution must not depend on the id.
  it('attributes a video title even without a youtube_id', () => {
    expect(resolveSavedWordSource({ ...base, videoTitle: 'Netflix' })).toEqual({
      kind: 'video',
      title: 'Netflix',
      replayable: false,
    });
  });

  it('attributes and allows replay when a video title carries a youtube_id', () => {
    expect(
      resolveSavedWordSource({ ...base, videoTitle: 'Extr@ French', youtube_id: 'abc123DEF45' }),
    ).toEqual({ kind: 'video', title: 'Extr@ French', replayable: true });
  });

  it('falls back to the text title when no video title is stored', () => {
    expect(resolveSavedWordSource({ ...base, textTitle: 'Le Petit Prince' })).toEqual({
      kind: 'text',
      title: 'Le Petit Prince',
      replayable: false,
    });
  });

  // The video title wins over the text title, and replayability is driven by
  // youtube_id alone — a video id with no titles still shows the date + play.
  it('prefers the video title over the text title', () => {
    expect(
      resolveSavedWordSource({ ...base, videoTitle: 'A video', textTitle: 'A book' }),
    ).toMatchObject({ kind: 'video', title: 'A video' });
  });

  it('is replayable with a youtube_id but no title', () => {
    expect(resolveSavedWordSource({ ...base, youtube_id: 'abc123DEF45' })).toEqual({
      kind: 'none',
      replayable: true,
    });
  });

  it('renders the date only when the context carries no title', () => {
    expect(resolveSavedWordSource(base)).toEqual({ kind: 'none', replayable: false });
    expect(resolveSavedWordSource(undefined)).toEqual({ kind: 'none', replayable: false });
    expect(resolveSavedWordSource(null)).toEqual({ kind: 'none', replayable: false });
  });

  it('treats whitespace-only titles as absent', () => {
    expect(resolveSavedWordSource({ ...base, videoTitle: '   ', textTitle: 'A book' })).toEqual({
      kind: 'text',
      title: 'A book',
      replayable: false,
    });
  });
});
