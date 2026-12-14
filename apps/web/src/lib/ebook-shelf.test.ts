import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { ShelfItem } from '@langplayer/shared';
import { ebookShelf } from './ebook-shelf';
import type { EpubSummary } from './epub-store';
import { zipEpubFolder } from './epub-folder';

function row(sha256: string, title = sha256) {
  return { kind: 'ebook', sha256, title, l2: 'es' } as ShelfItem;
}

function copy(id: string) {
  return { id, fileName: 'old.epub', language: 'fr' } as EpubSummary;
}

function compareDevices(rows: ShelfItem[]) {
  // The laptop holds three files, the desktop one. The private session
  // starts empty. Each has its own local records and sync history.
  const devices = [rows.slice(1), rows.slice(0, 1), []].map(files => ({
    books: files.map(file => copy(file.sha256)),
    synced: new Set(files.map(file => file.sha256)),
  }));
  for (const live of [rows, rows.slice(0, 1), [], rows]) {
    for (const device of devices) {
      const { local, remote } = ebookShelf(device.books, live, true, id => device.synced.has(id));
      const titles = [
        ...local.filter(book => book.language === 'es').map(book => book.fileName),
        ...remote.map(item => item.title),
      ];
      expect(titles.sort()).toEqual(live.map(item => item.title).sort());
    }
  }
}

it('converges across independent libraries on adds, removals and reimports', () => {
  compareDevices(['one', 'two', 'three', 'four'].map(id => row(id)));
});

it('keeps unconfirmed and unsynced files and never lets a stale flag hide a live row', () => {
  const books = [copy('synced'), copy('pending')];
  const synced = (id: string) => id !== 'pending';
  expect(ebookShelf(books, [], false, synced).local).toEqual(books);
  expect(ebookShelf(books, [row('missing')], true, synced)).toEqual({
    local: [books[1]], remote: [row('missing')],
  });
});

const folder = 'tmp/testing-assets/epub/es';
it.skipIf(!existsSync(folder))('matches the four Spanish test assets by their content hashes', async () => {
  const rows = [];
  for (const prefix of ['1864', '1917', '2012', '2015']) {
    const name = readdirSync(folder).find(file => file.startsWith(prefix))!;
    const path = join(folder, name);
    const bytes = statSync(path).isDirectory()
      ? new Uint8Array(await zipEpubFolder(readdirSync(path, { recursive: true, encoding: 'utf8' })
          .filter(file => statSync(join(path, file)).isFile())
          .map(file => ({
            path: join(name, file),
            file: new File([new Uint8Array(readFileSync(join(path, file)))], file),
          }))))
      : readFileSync(path);
    rows.push(row(createHash('sha256').update(bytes).digest('hex'), name));
  }
  compareDevices(rows);
});
