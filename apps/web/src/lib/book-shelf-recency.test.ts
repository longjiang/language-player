import { expect, it } from 'vitest';
import { bookShelfRowsByRecency, bookRecency } from './book-shelf-recency';

it('orders by selection rather than prep/upload, then moves a read book to the front', () => {
  const first = { id: 1, fileName: 'a.epub', addedAt: 100, localId: 'a' };
  const second = { id: 2, fileName: 'b.epub', addedAt: 99, localId: 'b' };
  const third = { id: 3, fileName: 'c.epub', addedAt: 98, localId: 'c' };
  const a = { id: 'a', addedAt: 100, lastReadAt: 0 };
  const b = { id: 'b', addedAt: 99, lastReadAt: 0 };
  const c = { id: 'c', addedAt: 98, lastReadAt: 0 };
  const older = { id: 'older', addedAt: 30, lastReadAt: 90 };
  const order = (books: typeof a[], imports: typeof first[]) => bookShelfRowsByRecency(books, imports).map(row => 'item' in row ? row.item.localId : row.book.id);
  expect(order([older], [first, second, third])).toEqual(['a', 'b', 'c', 'older']);
  expect(order([c, a, older], [first, second, third])).toEqual(['a', 'b', 'c', 'older']);
  expect(order([a, c, b, older], [second, third])).toEqual(['a', 'b', 'c', 'older']);
  expect(order([a, c, b, older], [])).toEqual(['a', 'b', 'c', 'older']);
  expect(order([a, { ...c, lastReadAt: 200 }, b, older], [third])).toEqual(['c', 'a', 'b', 'older']);
  expect(bookRecency({ addedAt: 100, lastReadAt: 50 })).toBe(100);
});
