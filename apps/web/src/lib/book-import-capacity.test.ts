import { expect, it } from 'vitest';
import type { BookImport, ShelfItem } from '@langplayer/shared';
import { bookImportCapacity } from './book-import-capacity';

const item = (sha256: string, l2 = 'zh', kind = 'ebook'): ShelfItem => ({ sha256, l2, kind } as ShelfItem);
const pending = (id: number, sha256?: string): BookImport => ({ id, fileName: `${id}.epub`, sha256 });

it('counts the authoritative language-specific shelf and gives only the remaining slots', () => {
  const items = [...Array.from({ length: 48 }, (_, index) => item(`zh-${index}`)), item('es-1', 'es'), item('zh-image', 'zh', 'image')];
  expect(bookImportCapacity({ accountLoaded: true, limit: 50, items }, 'zh', [])).toEqual({ count: 48, limit: 50, pending: 0, remaining: 2 });
  expect(bookImportCapacity({ accountLoaded: true, limit: 3, items }, 'es', [])).toEqual({ count: 1, limit: 3, pending: 0, remaining: 2 });
});

it('reserves pending slots, avoiding double counting cloud-landed and duplicate hashes', () => {
  const result = bookImportCapacity({ accountLoaded: true, limit: 5, items: [item('already')] }, 'zh', [
    pending(1, 'already'), pending(2, 'next'), pending(3, 'next'), pending(4),
  ]);
  expect(result).toEqual({ count: 1, limit: 5, pending: 2, remaining: 2 });
});

it('does not invent quota details before the actual shelf loads, and clamps exhausted quota to zero', () => {
  expect(bookImportCapacity({ accountLoaded: false, limit: 50, items: [] }, 'zh', [])).toBeNull();
  expect(bookImportCapacity({ accountLoaded: true, limit: 0, items: [] }, 'zh', [])).toBeNull();
  expect(bookImportCapacity({ accountLoaded: true, limit: 1, items: [item('a'), item('b')] }, 'zh', [pending(1)])).toEqual({ count: 2, limit: 1, pending: 1, remaining: 0 });
});
