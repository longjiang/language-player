// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SpellCharInput } from './spell-char-input';

afterEach(cleanup);

it('keeps the hint legible, distinguishes the caret and removes it when disabled', () => {
  const props = {
    value: '', expectedLength: 2, firstCharPlaceholder: '語',
    onChange: vi.fn(), onSubmit: vi.fn(),
  };
  const view = render(<SpellCharInput {...props} />);
  const hint = view.getByText('語');
  expect(hint.classList.contains('text-muted-foreground')).toBe(true);
  expect(hint.parentElement?.classList.contains('border-2')).toBe(true);
  expect(hint.parentElement?.nextElementSibling?.classList.contains('border-muted-foreground/80')).toBe(true);
  view.rerender(<SpellCharInput {...props} disabled />);
  expect(view.container.querySelector('.border-2')).toBeNull();
  expect(view.getByRole('textbox').hasAttribute('disabled')).toBe(true);
});
