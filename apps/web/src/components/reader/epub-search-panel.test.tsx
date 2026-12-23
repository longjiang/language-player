// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EpubSearchResult } from '@/hooks/use-epub';
import { EpubSearchPanel } from './epub-search-panel';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

afterEach(() => { cleanup(); localStorage.clear(); });

it('clears a pending book search without resurrecting stale results or saving a recent search', async () => {
  let finish!: (value: EpubSearchResult[]) => void;
  const onSearch = vi.fn(() => new Promise<EpubSearchResult[]>(resolve => { finish = resolve; }));
  const view = render(<EpubSearchPanel onSearch={onSearch} onNavigate={() => {}} />);
  const input = view.getByRole('textbox', { name: 'placeholder.search' }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'hola' } });
  fireEvent.submit(input.closest('form')!);
  expect(onSearch).toHaveBeenCalledWith('hola');
  fireEvent.click(view.getByRole('button', { name: 'action.clear' }));
  expect(input.value).toBe('');
  expect(view.queryByRole('button', { name: 'action.clear' })).toBeNull();
  await act(async () => finish([]));
  expect(input.value).toBe('');
  expect(view.queryByText('hola')).toBeNull();
  expect(localStorage.length).toBe(0);
});
