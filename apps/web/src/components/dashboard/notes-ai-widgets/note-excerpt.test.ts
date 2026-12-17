// @vitest-environment jsdom
/**
 * SPEC-146 — pure helpers behind the Notes widget's one-line excerpt and order.
 */
import { describe, expect, it } from 'vitest';
import {
  NOTE_EXCERPT_CHARS,
  noteExcerpt,
  sortNotesNewestFirst,
  toNotePreview,
} from './note-excerpt';

describe('noteExcerpt', () => {
  it('strips markdown, list markers and newlines into a single plain-text line', () => {
    const body =
      '# Heading\n\nThis is **bold** and [a link](https://example.com).\n\n- one\n- two\n\n1. third';
    expect(noteExcerpt(body)).toBe(
      'Heading This is bold and a link. one two third',
    );
    expect(noteExcerpt(body)).not.toContain('\n');
  });

  it('returns an empty excerpt for blank bodies', () => {
    expect(noteExcerpt('')).toBe('');
    expect(noteExcerpt('   \n\n\t')).toBe('');
    expect(noteExcerpt(null)).toBe('');
    expect(noteExcerpt(undefined)).toBe('');
  });

  it('caps long text with a trailing ellipsis and keeps the cap', () => {
    const out = noteExcerpt('word '.repeat(100));
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(NOTE_EXCERPT_CHARS + 1);
    expect(noteExcerpt('short', 3)).toBe('sho…');
  });

  it('builds a preview with the title preserved', () => {
    expect(toNotePreview({ id: 4, title: 'Trip plan' }, '**Day one**\nAt the station')).toEqual({
      id: 4,
      title: 'Trip plan',
      excerpt: 'Day one At the station',
    });
    expect(toNotePreview({ id: 5, title: '' }, '')).toEqual({
      id: 5,
      title: '',
      excerpt: '',
    });
  });
});

describe('sortNotesNewestFirst', () => {
  it('orders by created_on descending without mutating the input', () => {
    const input = [
      { id: 1, title: 'old', created_on: '2026-01-01T00:00:00Z' },
      { id: 2, title: 'new', created_on: '2026-03-01T00:00:00Z' },
      { id: 3, title: 'mid', created_on: '2026-02-01T00:00:00Z' },
    ];
    expect(sortNotesNewestFirst(input).map((note) => note.id)).toEqual([2, 3, 1]);
    expect(input.map((note) => note.id)).toEqual([1, 2, 3]);
  });

  it('puts notes without a date last', () => {
    const sorted = sortNotesNewestFirst([
      { id: 1, title: 'undated' },
      { id: 2, title: 'dated', created_on: '2026-01-01T00:00:00Z' },
    ]);
    expect(sorted.map((note) => note.id)).toEqual([2, 1]);
  });
});
