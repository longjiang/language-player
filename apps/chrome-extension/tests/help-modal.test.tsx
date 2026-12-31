// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { HelpModal } from '../src/components/HelpModal';
import english from '../_locales/en/messages.json';
import french from '../_locales/fr/messages.json';

let messages: Record<string, { message: string }> = english;
vi.mock('../src/i18n', () => ({ t: (key: string) => messages[key]?.message ?? '[missing]' }));
afterEach(() => { cleanup(); messages = english; });

it('opens the reading topic, searches visible labels and keeps all five guides readable', () => {
  const close = vi.fn();
  render(<HelpModal open initialTopic="reading" onOpenChange={close} />);
  const article = () => screen.getByRole('article');
  expect(within(article()).getByRole('heading', { level: 3 }).textContent).toBe(english.helpReadingTitle.message);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: english.leading.message } });
  expect(within(screen.getByRole('navigation')).getAllByRole('button')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: english.helpSettingsTitle.message }));
  expect(within(article()).getByText(english.leading.message).tagName).toBe('STRONG');
  fireEvent.change(search, { target: { value: 'zzzzz' } });
  expect(screen.getByRole('status').textContent).toBe(english.noResults.message);
  fireEvent.change(search, { target: { value: '' } });
  const buttons = within(screen.getByRole('navigation')).getAllByRole('button');
  expect(buttons).toHaveLength(5);
  for (const button of buttons) {
    fireEvent.click(button);
    expect(button.getAttribute('aria-current')).toBe('page');
    expect(article().textContent).not.toMatch(/\{[#@]|\[missing\]/);
    expect(within(article()).getByRole('heading', { name: 'Tips' })).toBeTruthy();
    expect(within(article()).getByRole('button', { name: english.sendFeedback.message })).toBeTruthy();
  }
  fireEvent.click(buttons[0]!);
  expect(article().querySelectorAll('[aria-hidden=true] svg')).toHaveLength(3);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledWith(false);
});

it('resolves translated control labels and still supports plain-text catalogs', () => {
  messages = { ...english, translate: { message: 'Test translation control' } };
  const { rerender } = render(<HelpModal open onOpenChange={vi.fn()} />);
  expect(screen.getByText('Test translation control').tagName).toBe('STRONG');
  messages = french;
  rerender(<HelpModal open onOpenChange={vi.fn()} />);
  const article = screen.getByRole('article');
  expect(article.textContent).toContain(french.helpWatchingBody.message.split('\n\n')[0]);
  expect(within(article).getByText(french.iSpeak.message).tagName).toBe('STRONG');
  expect(within(article).getByText(french.translate.message).tagName).toBe('STRONG');
  expect(article.textContent).not.toMatch(/\{[#@]|\[missing\]/);
  messages = { ...french, helpWatchingBody: { message: 'Texte sans marqueurs.' } };
  rerender(<HelpModal open onOpenChange={vi.fn()} />);
  expect(screen.getByRole('article').textContent).toContain('Texte sans marqueurs.');
});
