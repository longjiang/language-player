// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EpubImportCapacityDialog } from './epub-import-capacity-dialog';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
const capacity = { count: 48, limit: 50, pending: 0, remaining: 2 };
const source = (fileName: string) => ({ fileName, fileSize: 100, read: vi.fn() });

it('preselects two slots, allows swapping the choice, and confirms only chosen files in original order without reading', () => {
  const files = ['A.epub', 'B.epub', 'C.epub', 'D.epub'].map(source);
  const confirm = vi.fn();
  render(<EpubImportCapacityDialog selection={{ files, failures: [] }} capacity={capacity} onCancel={vi.fn()} onConfirm={confirm} />);
  const a = screen.getByRole('checkbox', { name: 'A.epub' }) as HTMLInputElement;
  const b = screen.getByRole('checkbox', { name: 'B.epub' }) as HTMLInputElement;
  const d = screen.getByRole('checkbox', { name: 'D.epub' }) as HTMLInputElement;
  expect(a.checked).toBe(true); expect(b.checked).toBe(true); expect(d.disabled).toBe(true);
  fireEvent.click(a); fireEvent.click(d);
  fireEvent.click(screen.getByRole('button', { name: 'action.import (2)' }));
  expect(confirm).toHaveBeenCalledWith({ files: [files[1], files[3]], failures: [] });
  for (const file of files) expect(file.read).not.toHaveBeenCalled();
});

it('cancels without invoking any deferred reader or confirmation', () => {
  const files = ['A.epub', 'B.epub', 'C.epub'].map(source);
  const cancel = vi.fn(), confirm = vi.fn();
  render(<EpubImportCapacityDialog selection={{ files, failures: [] }} capacity={capacity} onCancel={cancel} onConfirm={confirm} />);
  fireEvent.click(screen.getByRole('button', { name: 'action.cancel' }));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(confirm).not.toHaveBeenCalled();
  for (const file of files) expect(file.read).not.toHaveBeenCalled();
});

it('changes the selection limit when reservations change and prevents a now-over-limit confirmation', () => {
  const files = ['A.epub', 'B.epub', 'C.epub'].map(source);
  const confirm = vi.fn();
  const props = { selection: { files, failures: [] }, onCancel: vi.fn(), onConfirm: confirm };
  const view = render(<EpubImportCapacityDialog {...props} capacity={capacity} />);
  view.rerender(<EpubImportCapacityDialog {...props} capacity={{ ...capacity, pending: 1, remaining: 1 }} />);
  expect((screen.getByRole('button', { name: 'action.import (2)' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'A.epub' }));
  fireEvent.click(screen.getByRole('button', { name: 'action.import (1)' }));
  expect(confirm).toHaveBeenCalledWith({ files: [files[1]], failures: [] });
});
