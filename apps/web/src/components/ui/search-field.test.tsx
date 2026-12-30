// @vitest-environment jsdom
import { useState, createRef } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchField } from './search-field';

afterEach(cleanup);

function Controlled({ onSubmit = vi.fn(), disabled = false, readOnly = false }: {
  onSubmit?: ReturnType<typeof vi.fn>; disabled?: boolean; readOnly?: boolean;
}) {
  const [value, setValue] = useState('');
  return (
    <form onSubmit={event => { event.preventDefault(); onSubmit(value); }} dir="rtl">
      <SearchField type="search" placeholder="Search words"
        value={value} onChange={event => setValue(event.target.value)}
        onClear={() => setValue('')} clearLabel="Clear filter"
        disabled={disabled} readOnly={readOnly} className="h-10 pl-3 pr-3"
        wrapperClassName="flex-1" />
      <button type="submit">Search</button>
    </form>
  );
}

describe('SearchField', () => {
  it('embeds one decorative search icon and a clear control at physical opposite edges', () => {
    const view = render(<Controlled />);
    const input = view.getByRole('searchbox', { name: 'Search words' }) as HTMLInputElement;
    const wrapper = input.parentElement!;
    expect(wrapper.classList.contains('relative')).toBe(true);
    expect(wrapper.classList.contains('flex-1')).toBe(true);
    const search = wrapper.querySelector('svg');
    expect(search?.getAttribute('aria-hidden')).toBe('true');
    expect(search?.classList.contains('left-3')).toBe(true);
    expect(search?.classList.contains('pointer-events-none')).toBe(true);
    expect(input.classList.contains('pl-9')).toBe(true);
    expect(input.classList.contains('pr-9')).toBe(true);
    expect(input.classList.contains('pl-3')).toBe(false);
    expect(input.classList.contains('[&::-webkit-search-cancel-button]:hidden')).toBe(true);
    expect(view.queryByRole('button', { name: 'Clear filter' })).toBeNull();
    fireEvent.change(input, { target: { value: 'hola' } });
    const clear = view.getByRole('button', { name: 'Clear filter' });
    expect(clear.parentElement).toBe(wrapper);
    expect(clear.classList.contains('right-0.5')).toBe(true);
    expect(clear.getAttribute('type')).toBe('button');
    expect(clear.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Clicking clear does not steal focus from an active input, which matters
    // for dictionary suggestions and keyboard-based filtering.
    expect(fireEvent.mouseDown(clear)).toBe(false);
    fireEvent.click(clear);
    expect(input.value).toBe('');
    expect(view.queryByRole('button', { name: 'Clear filter' })).toBeNull();
  });

  it('preserves explicit submission and calling a clear action never submits the surrounding form', () => {
    const submitted = vi.fn();
    const view = render(<Controlled onSubmit={submitted} />);
    const input = view.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'pasar' } });
    fireEvent.submit(input.closest('form')!);
    expect(submitted).toHaveBeenCalledWith('pasar');
    fireEvent.click(view.getByRole('button', { name: 'Clear filter' }));
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the field when the focused clear button disappears', () => {
    const view = render(<Controlled />);
    const input = view.getByRole('searchbox');
    fireEvent.change(input, { target: { value: '東京' } });
    const clear = view.getByRole('button', { name: 'Clear filter' });
    clear.focus();
    fireEvent.click(clear);
    expect(document.activeElement).toBe(input);
  });

  it('forwards ref, keyboard/blur handlers, browser input options and password-manager suppression', () => {
    const ref = createRef<HTMLInputElement>();
    const key = vi.fn(), blur = vi.fn();
    const view = render(<SearchField ref={ref} aria-label="Dictionary search"
      value="test" onChange={() => {}} onClear={() => {}} clearLabel="Clear"
      onKeyDown={key} onBlur={blur} autoComplete="off" inputMode="search"
      data-1p-ignore="true" />);
    const input = view.getByRole('textbox', { name: 'Dictionary search' });
    expect(ref.current).toBe(input);
    expect(input.getAttribute('inputmode')).toBe('search');
    expect(input.getAttribute('data-1p-ignore')).toBe('true');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(key).toHaveBeenCalledTimes(1);
    expect(blur).toHaveBeenCalledTimes(1);
  });

  it('does not expose a clear action for disabled or read-only fields', () => {
    const view = render(<SearchField disabled value="one" onChange={() => {}}
      onClear={() => {}} clearLabel="Clear" />);
    expect(view.queryByRole('button', { name: 'Clear' })).toBeNull();
    view.rerender(<SearchField readOnly value="one" onChange={() => {}}
      onClear={() => {}} clearLabel="Clear" />);
    expect(view.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});
