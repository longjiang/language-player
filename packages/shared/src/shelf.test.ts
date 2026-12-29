import { ebookShelf, pdfShelfPageCount, bookShelfAvailabilityLine, bookShelfNameMatches, bookShelfRows, createBookImports, importStatus, type BookImport } from './ebook-shelf';
import { describe, expect, it } from 'vitest';
import { admitImage, dashboardShelfImageId, dashboardShelfImageSha, firstDashboardShelfImage, isImageUnsynced, newestLastOpened, remoteShelfItems, shelfSurfaceHasContent, sortByAddedAt } from './constants';

const item = (sha: string, l2: string, kind = 'image') => ({ kind, sha256: sha, l2 });

describe('remoteShelfItems', () => {
  it('lists shelf items of the asked kind and language that the device lacks', () => {
    expect(
      remoteShelfItems([item('a', 'fr'), item('b', 'fr')], ['a'], 'image', 'fr').map((r) => r.sha256),
    ).toEqual(['b']);
  });

  it('never mixes kinds — an image must not render on the book shelf', () => {
    const out = remoteShelfItems(
      [item('d', 'fr', 'ebook'), item('e', 'fr', 'image')],
      [],
      'ebook',
      'fr',
    );
    expect(out.map((r) => r.sha256)).toEqual(['d']);
  });

  it('shows an untagged item everywhere, and skips other languages', () => {
    expect(remoteShelfItems([item('f', '')], [], 'image', 'fr')).toHaveLength(1);
    expect(remoteShelfItems([item('g', 'ja')], [], 'image', 'fr')).toHaveLength(0);
  });

  it('does not repeat what this device already holds', () => {
    expect(remoteShelfItems([item('h', 'fr')], ['h'], 'image', 'fr')).toHaveLength(0);
  });
});

describe('SPEC-146 dashboard cloud image', () => {
  const sha = 'a'.repeat(64);
  const other = 'b'.repeat(64);
  const rows = [
    { sha256: sha, kind: 'ebook', l2: 'es' },
    { sha256: sha, kind: 'image', l2: 'fr' },
    { sha256: other, kind: 'image', l2: 'es' },
    { sha256: sha, kind: 'image', l2: 'es' },
  ] as const;
  it('selects the first image in the current language, not a book or another language', () => {
    expect(firstDashboardShelfImage(rows, 'es')).toBe(rows[2]);
    expect(firstDashboardShelfImage(rows, 'zh')).toBeNull();
  });
  it('round-trips cloud deep links and resolves only an exact authorized-language image', () => {
    expect(dashboardShelfImageSha(dashboardShelfImageId(sha))).toBe(sha);
    expect(firstDashboardShelfImage(rows, 'es', sha)).toBe(rows[3]);
    expect(firstDashboardShelfImage(rows, 'zh', sha)).toBeNull();
    expect(dashboardShelfImageSha(sha)).toBeNull();
    expect(dashboardShelfImageSha('cloud:invalid')).toBeNull();
  });
});

describe('shelfSurfaceHasContent', () => {
  it('counts a shelf item, so a fresh device still renders its shelf', () => {
    expect(shelfSurfaceHasContent(0, 3)).toBe(true);
    expect(shelfSurfaceHasContent(2, 0)).toBe(true);
  });

  it('is empty only when nothing exists anywhere', () => {
    expect(shelfSurfaceHasContent(0, 0)).toBe(false);
  });
});

describe('sortByAddedAt', () => {
  it('merges local and online-only items into one chronological list, newest last', () => {
    const rows = [
      { key: 'remote-late', at: 300 },
      { key: 'local-early', at: 100 },
      { key: 'remote-early', at: 200 },
      { key: 'local-late', at: 400 },
    ];
    expect(sortByAddedAt(rows, (row) => row.at).map((row) => row.key)).toEqual([
      'local-early',
      'remote-early',
      'remote-late',
      'local-late',
    ]);
  });

  it('puts an item without a timestamp first, and keeps equal stamps in place', () => {
    const rows = [
      { key: 'stamped', at: 100 },
      { key: 'unstamped', at: null },
      { key: 'same-stamp', at: 100 },
    ];
    expect(sortByAddedAt(rows, (row) => row.at).map((row) => row.key)).toEqual([
      'unstamped',
      'stamped',
      'same-stamp',
    ]);
  });

  describe('isImageUnsynced', () => {
    const shelf = [
      { kind: 'image', sha256: 'aaa' },
      { kind: 'ebook', sha256: 'bbb' },
    ];

    it('is false only when the image itself is on the shelf', () => {
      expect(isImageUnsynced('aaa', shelf)).toBe(false);
    });

    it('is true when the entry has no key yet', () => {
      expect(isImageUnsynced(null, shelf)).toBe(true);
      expect(isImageUnsynced(undefined, shelf)).toBe(true);
    });

    it('is true for a key the shelf does not hold, even if it is an ebook key', () => {
      // A locally hashed image that never uploaded: the key proves nothing.
      expect(isImageUnsynced('ccc', shelf)).toBe(true);
      expect(isImageUnsynced('bbb', shelf)).toBe(true);
    });
  });

  describe('newestLastOpened', () => {
    const row = (sha: string, l2: string, at: number | null, kind = 'image') =>
      ({ kind, sha256: sha, l2, lastOpenedAt: at });

    it('returns the most recently opened row of the surface kind', () => {
      const rows = [row('a', 'fr', 10), row('b', 'fr', 30), row('c', 'fr', 20)];
      expect(newestLastOpened(rows, 'image', 'fr')?.sha256).toBe('b');
    });

    it('ignores other kinds, other languages and rows never opened', () => {
      const rows = [row('book', 'fr', 99, 'ebook'), row('es', 'es', 99), row('none', 'fr', null), row('ok', 'fr', 5)];
      expect(newestLastOpened(rows, 'image', 'fr')?.sha256).toBe('ok');
    });

    it('counts an untagged row for the current language, like the shelf does', () => {
      const rows = [row('untagged', '', 7)];
      expect(newestLastOpened(rows, 'image', 'fr')?.sha256).toBe('untagged');
    });

    it('returns null when nothing has an access time', () => {
      expect(newestLastOpened([row('a', 'fr', null)], 'image', 'fr')).toBeNull();
      expect(newestLastOpened([], 'image', 'fr')).toBeNull();
    });
  });

  describe('admitImage', () => {
    const base = { bytes: 1000, alreadyOnShelf: false, countedForLanguage: 0, limit: 3 };

    it('admits an image that fits and has room', () => {
      expect(admitImage(base)).toEqual({ ok: true });
    });

    it('refuses an image over the post-downscale cap', () => {
      expect(admitImage({ ...base, bytes: 2_000_001 })).toEqual({ ok: false, reason: 'too_large' });
    });

    it('refuses a new image at the limit', () => {
      expect(admitImage({ ...base, countedForLanguage: 3 })).toEqual({ ok: false, reason: 'limit' });
    });

    it('admits a duplicate even at the limit, because it adds no row', () => {
      expect(admitImage({ ...base, countedForLanguage: 9, alreadyOnShelf: true })).toEqual({ ok: true });
    });

    it('checks size before the limit, so the message names the real problem', () => {
      expect(admitImage({ ...base, bytes: 9_000_000, countedForLanguage: 9 }))
        .toEqual({ ok: false, reason: 'too_large' });
    });
  });
});

describe('book import queue', () => {
  it('publishes all names immediately and advances independently of preparation and errors', async () => {
    let cards: BookImport[] = [];
    const queue = createBookImports(items => { cards = items; });
    const [first, second, duplicate] = queue.begin(['a.pdf', 'b.epub', 'a.pdf']);
    expect(cards.map(importStatus)).toEqual(Array(3).fill('msg.book_preparing'));
    duplicate!.finish();
    expect(cards).toHaveLength(2);
    first!.update({ localId: 'a' });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const upload = first!.upload(async progress => {
      progress(0.42);
      await gate;
      throw new Error('offline');
    });
    second!.update({ localId: 'b', title: 'Book B', coverUrl: 'local.jpg' });
    const next = second!.upload(async progress => {
      expect(cards.map(item => item.localId)).toEqual(['b']);
      progress(0.99);
      expect(cards[0]?.progress).toBe(99);
    });
    await Promise.resolve();
    expect(cards.map(importStatus)).toEqual(['msg.book_uploading', 'msg.upload_pending']);
    expect(cards[0]?.progress).toBe(42);
    expect(cards[1]?.coverUrl).toBe('local.jpg');
    release();
    await expect(upload).rejects.toThrow('offline');
    await next;
    expect(cards).toEqual([]);
  });
});

it('replaces dimmed covers in shelf order regardless of upload completion order', () => {
  const books = ['existing', 'b', 'a'].map(id => ({ id }));
  const imports = ['a', 'b'].map((localId, id) => ({ id, localId, fileName: localId }));
  for (const active of [imports, imports.slice(1), imports.slice(0, 1), []]) {
    const rows = bookShelfRows(books, active);
    expect(rows.map(row => 'item' in row ? row.item.localId : row.book.id)).toEqual(['existing', 'b', 'a']);
    expect(rows.filter(row => 'item' in row)).toHaveLength(active.length);
  }
});

it('rolls back only the failed new book before exposing the next upload', async () => {
  let cards: BookImport[] = [];
  const imports = createBookImports(rows => { cards = rows; });
  const [a, b] = imports.begin(['a.epub', 'b.pdf']);
  const events: string[] = [];
  const failed = a!.upload(async () => { throw new Error('offline'); }, async () => {
    expect(cards.map(row => row.fileName)).toEqual(['a.epub', 'b.pdf']);
    events.push('rollback a');
  });
  const success = b!.upload(async () => {
    expect(cards.map(row => row.fileName)).toEqual(['b.pdf']);
    events.push('upload b');
  }, async () => { events.push('rollback b'); });
  await Promise.all([failed, success]);
  expect(events).toEqual(['rollback a', 'upload b']);
  expect(cards).toEqual([]);
});

describe('bookShelfNameMatches', () => {
  it('handles mixed case, trimmed input, extensions and composed/decomposed names consistently', () => {
    expect(bookShelfNameMatches('1991 Winter - Diego.pdf', '  DIEGO ')).toBe(true);
    expect(bookShelfNameMatches('1991 Winter - Diego.pdf', '.PDF')).toBe(true);
    expect(bookShelfNameMatches('La independencia de Me\u0301xico', 'MÉXICO')).toBe(true);
    expect(bookShelfNameMatches('La independencia de México', 'ME\u0301XICO')).toBe(true);
    expect(bookShelfNameMatches('1991 Winter - Diego.pdf', 'Villalpando')).toBe(false);
    expect(bookShelfNameMatches(null, 'missing')).toBe(false);
    expect(bookShelfNameMatches(null, '  ')).toBe(true);
  });
});


describe('PDF page counts', () => {
  it('does not mistake EPUB, invalid or missing counts for PDF source pages', () => {
    expect(pdfShelfPageCount({ format: 'pdf', pdfPageCount: 40 })).toBe(40);
    expect(pdfShelfPageCount({ mime: 'application/pdf', pdfPageCount: 1 })).toBe(1);
    expect(pdfShelfPageCount({ format: 'epub', pdfPageCount: 40 })).toBeNull();
    expect(pdfShelfPageCount({ format: 'pdf', pdfPageCount: 0 })).toBeNull();
    expect(pdfShelfPageCount({ format: 'pdf', pdfPageCount: 1.5 })).toBeNull();
    expect(pdfShelfPageCount({ format: 'pdf' })).toBeNull();
    expect(bookShelfAvailabilityLine('40 pages', 'Online only')).toBe('40 pages · Online only');
    expect(bookShelfAvailabilityLine(null, 'Online only')).toBe('Online only');
  });

  it('prefers cloud count but never loses a locally known count when old server omits it', () => {
    const local = { id: 'hash', fileName: 'file.pdf', format: 'pdf', language: 'es', coverUrl: null, pdfPageCount: 40 };
    const cloud = { kind: 'ebook', sha256: 'hash', title: 'file.pdf', l2: 'es', mime: 'application/pdf' } as import('./constants').ShelfItem;
    expect(ebookShelf([local], [cloud], true, () => true).local[0]?.pdfPageCount).toBe(40);
    expect(ebookShelf([local], [{ ...cloud, pdfPageCount: 42 }], true, () => true).local[0]?.pdfPageCount).toBe(42);
    expect(ebookShelf([], [{ ...cloud, pdfPageCount: 42 }], true, () => false).remote[0]?.pdfPageCount).toBe(42);
  });
});
