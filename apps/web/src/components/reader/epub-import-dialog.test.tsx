// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EpubImportDialog } from './epub-import-dialog';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

it('lists duplicate selections together in a single informative dialog', () => {
  render(<EpubImportDialog failures={[]} duplicates={['A.epub', 'B.epub']} onClose={vi.fn()} />);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'title.duplicate_books' })).toBeTruthy();
  expect(screen.getByText('msg.epub_import_duplicates')).toBeTruthy();
  expect(screen.getByText('A.epub')).toBeTruthy();
  expect(screen.getByText('B.epub')).toBeTruthy();
  expect(screen.queryByText('msg.epub_import_failures')).toBeNull();
});

it('keeps duplicate notices and actual import failures in the same dialog', () => {
  render(<EpubImportDialog failures={[{ fileName: 'bad.epub', fileSize: 10, reasonKey: 'msg.epub_file_unreadable' }]} duplicates={['A.epub']} onClose={vi.fn()} />);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByText('bad.epub')).toBeTruthy();
  expect(screen.getByText('A.epub')).toBeTruthy();
  expect(screen.getByText('msg.epub_import_failures')).toBeTruthy();
  expect(screen.getByText('msg.epub_import_duplicates')).toBeTruthy();
});
