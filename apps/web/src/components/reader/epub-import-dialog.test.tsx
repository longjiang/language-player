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

it('lists Pro quota refusals, transient errors and duplicates in one dialog without an upgrade message', () => {
  render(<EpubImportDialog failures={[
    { fileName: 'Cap.epub', fileSize: 10, reasonKey: 'msg.sync_shelf_reason_limit' },
    { fileName: 'Slow.epub', fileSize: 20, reasonKey: 'msg.book_upload_failed' },
  ]} duplicates={['Duplicate.epub']} quota={{ count: 50, limit: 50, isPro: true }} onClose={vi.fn()} />);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByText('msg.epub_import_quota_pro')).toBeTruthy();
  expect(screen.queryByText('msg.epub_import_quota_free')).toBeNull();
  expect(screen.getByText('Cap.epub')).toBeTruthy();
  expect(screen.getByText('Slow.epub')).toBeTruthy();
  expect(screen.getByText('Duplicate.epub')).toBeTruthy();
});

it('uses the free-plan message for a confirmed free quota and a neutral message if count is unknown', () => {
  const failures = [{ fileName: 'Cap.epub', fileSize: 10, reasonKey: 'msg.sync_shelf_reason_limit' }];
  const view = render(<EpubImportDialog failures={failures} quota={{ count: 3, limit: 3, isPro: false }} onClose={vi.fn()} />);
  expect(screen.getByText('msg.epub_import_quota_free')).toBeTruthy();
  view.rerender(<EpubImportDialog failures={failures} quota={{ limit: 50, isPro: true }} onClose={vi.fn()} />);
  expect(screen.getByText('msg.epub_import_quota_limit')).toBeTruthy();
  expect(screen.queryByText('msg.epub_import_quota_free')).toBeNull();
});
