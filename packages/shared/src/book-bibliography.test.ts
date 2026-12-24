import { describe, expect, it } from 'vitest';
import { bookBibliographicDisplay, bookBibliographicByline, bookBibliographicMatches, ebookShelf, bookPublicationYear } from './ebook-shelf';

describe('bibliographic display and filtering', () => {
  it('preserves original filename and displays embedded title separately', () => {
    const book = { title: 'legacy name', fileName: 'original.epub', bookTitle: 'Actual Title', author: 'Áuthor', publicationYear: 1935 };
    expect(bookBibliographicDisplay(book)).toEqual({ fileName: 'original.epub', title: 'Actual Title', author: 'Áuthor', publicationYear: 1935 });
    for (const term of ['actual title', 'A\u0301uthor', '1935', 'original.epub', 'title 1935']) expect(bookBibliographicMatches(book, term)).toBe(true);
    expect(bookBibliographicMatches(book, '1936')).toBe(false);
  });
  it('falls back gracefully for older files and unknown years', () => {
    expect(bookBibliographicDisplay({ title: 'old.epub' })).toEqual({ title: 'old', fileName: 'old.epub', author: '', publicationYear: null });
    expect(bookPublicationYear('2020-06-01')).toBe(2020);
    expect(bookPublicationYear('unknown')).toBeNull();
  });
});

it('uses plain creator name and a middle dot only if both values are known', () => {
  expect(bookBibliographicByline({ author: '鲁迅 著', publicationYear: 1923 })).toBe('鲁迅 · 1923');
  expect(bookBibliographicByline({ author: '鲁迅著' })).toBe('鲁迅');
  expect(bookBibliographicByline({ publicationYear: 1923 })).toBe('1923');
});
