// @vitest-environment jsdom
import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { EBOOK_SYNC_MAX_BYTES } from '@langplayer/shared';
import { EpubUpload, type EpubUploadResult } from './epub-upload';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, args?: { size?: number }) =>
  key === 'msg.book_upload_limit' ? `Up to ${args?.size} MB per file` : key }));

it('reports the entire selection before reading any file and isolates a failed read', async () => {
  const selected = vi.fn<(result: EpubUploadResult) => void>();
  const { container } = render(<EpubUpload slot onFilesProcessed={selected} />);
  const unreadable = vi.fn().mockRejectedValue(new Error('unreadable'));
  const readable = vi.fn().mockResolvedValue(new ArrayBuffer(10));
  fireEvent.change(container.querySelector('input')!, { target: { files: [
    { name: 'a.epub', size: 20, arrayBuffer: unreadable },
    { name: 'b.pdf', size: 10, arrayBuffer: readable },
    { name: 'c.txt', size: 1 },
  ] } });
  const { files, failures } = selected.mock.calls[0]![0];
  expect(files.map(file => file.fileName)).toEqual(['a.epub', 'b.pdf']);
  expect(failures[0]?.fileName).toBe('c.txt');
  expect(unreadable).not.toHaveBeenCalled();
  expect(readable).not.toHaveBeenCalled();
  await expect(files[0]!.read()).rejects.toThrow('unreadable');
  await expect(files[1]!.read()).resolves.toMatchObject({ fileName: 'b.pdf', fileSize: 10 });
});

it('shows book formats without advertising ZIP wrappers on the shelf', () => {
  const { getByText, queryByText } = render(<EpubUpload slot onFilesProcessed={vi.fn()} />);
  expect(queryByText(/zip/i)).toBeNull();
  for (const format of ['EPUB', 'PDF', 'FB2', 'MOBI', 'AZW3']) {
    expect(getByText(format)).toBeTruthy();
  }
});

it.each([{ dense: true }, { slot: true }, {}])('shows the 128 MB per-file cap in every picker layout', props => {
  const { getByText } = render(<EpubUpload {...props} onFilesProcessed={vi.fn()} />);
  expect(getByText('Up to 128 MB per file')).toBeTruthy();
});

it('accepts the exact shared file cap and rejects one additional byte before reading', () => {
  expect(EBOOK_SYNC_MAX_BYTES).toBe(128 * 1024 * 1024);
  const selected = vi.fn<(result: EpubUploadResult) => void>();
  const { container } = render(<EpubUpload onFilesProcessed={selected} />);
  const read = vi.fn();
  const formats = ['pdf', 'epub', 'fb2', 'mobi', 'azw3'];
  fireEvent.change(container.querySelector('input')!, { target: { files: formats.flatMap(ext => [
    { name: `limit.${ext}`, size: EBOOK_SYNC_MAX_BYTES, arrayBuffer: read },
    { name: `over.${ext}`, size: EBOOK_SYNC_MAX_BYTES + 1, arrayBuffer: read },
  ]) } });
  const { files, failures } = selected.mock.calls[0]![0];
  expect(files).toHaveLength(5);
  expect(failures.map(error => error.reasonKey)).toEqual(Array(5).fill('msg.sync_shelf_reason_size'));
  expect(read).not.toHaveBeenCalled();
});

it('keeps the dashboard upload action above individually wrapping formats and the size limit', () => {
  const processed = vi.fn<(result: EpubUploadResult) => void>();
  const { container, getByRole, getByText } = render(
    <EpubUpload dense buttonLabelKey="action.upload" onFilesProcessed={processed} />,
  );
  const dropzone = getByRole('button', { name: 'msg.drop_epub_here' });
  const button = getByRole('button', { name: 'action.upload' });
  const formats = getByText('EPUB').parentElement!;
  const size = getByText('Up to 128 MB per file');
  expect(dropzone.className).toContain('flex-col');
  expect(formats.className).toContain('flex-wrap');
  expect(button.compareDocumentPosition(formats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(formats.compareDocumentPosition(size) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect([...formats.children].map(child => child.textContent)).toEqual(['EPUB', 'PDF', 'FB2', 'MOBI', 'AZW3']);
  const click = vi.spyOn(container.querySelector('input')!, 'click').mockImplementation(() => {});
  fireEvent.click(button);
  fireEvent.click(dropzone);
  fireEvent.keyDown(dropzone, { key: 'Enter' });
  fireEvent.keyDown(button, { key: 'Enter' });
  expect(click).toHaveBeenCalledTimes(3);
  expect(processed).not.toHaveBeenCalled();
});

it('registers every dropped package and ordinary file before traversal begins', async () => {
  const selected = vi.fn<(result: EpubUploadResult) => void>();
  const { container } = render(<EpubUpload slot onFilesProcessed={selected} />);
  const openDir = vi.fn();
  const file = { name: 'middle.pdf', size: 10, arrayBuffer: vi.fn(async () => new ArrayBuffer(10)) };
  const directory = (name: string) => ({ webkitGetAsEntry: () => ({
    name, isDirectory: true, isFile: false, createReader: openDir,
  }) });
  fireEvent.drop(container.querySelector('[role=button]')!, {
    dataTransfer: { items: [directory('first.epub'), { getAsFile: () => file }, directory('last.epub')], files: [file] },
  });
  const batch = selected.mock.calls[0]![0];
  expect(batch.files.map(book => book.fileName)).toEqual(['first.epub', 'middle.pdf', 'last.epub']);
  expect(batch.failures).toEqual([]);
  expect(openDir).not.toHaveBeenCalled();
  expect(file.arrayBuffer).not.toHaveBeenCalled();
  expect((await batch.files[1]!.read())?.fileName).toBe('middle.pdf');
});
