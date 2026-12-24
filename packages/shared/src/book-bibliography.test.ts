import { describe, expect, it } from 'vitest';
import { bookBibliographicDisplay, bookBibliographicByline, bookBibliographicMatches, ebookShelf, bookPublicationYear, sortedBookShelfRows } from './ebook-shelf';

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

it('prefers the original filename over clearly non-bibliographic title metadata', () => {
  expect(bookBibliographicDisplay({fileName: 'History.pdf', bookTitle: 'Crack by someone.'}).title).toBe('History');
  expect(bookBibliographicDisplay({fileName: 'History.pdf', bookTitle: '14413876'}).title).toBe('History');
  expect(bookBibliographicDisplay({fileName: 'Orwell.epub', bookTitle: '1984'}).title).toBe('1984');
});


it('preserves pending drop order and mixes remote activity into recent ordering', () => {
  const local = [{ id: 'l', fileName: 'Local.epub', addedAt: 20, lastReadAt: 30 }];
  const imports = [{ id: 1, fileName: 'First.epub', addedAt: 42 }, { id: 2, fileName: 'Second.epub', addedAt: 41 }];
  const remote = [{ kind:'ebook', sha256:'r', fileId:'r', l2:'en', title:'Cloud', author:'', ocrMarkdown:null, byteSize:1, mime:'application/epub+zip', addedAt:5, lastOpenedAt:40, updatedAt:999 }] as import('./constants').ShelfItem[];
  expect(sortedBookShelfRows(local, imports, remote, 'recent').map(row => 'book' in row ? row.book.fileName : 'remote' in row ? row.remote.title : row.item.fileName)).toEqual(['First.epub','Second.epub','Cloud','Local.epub']);
});
