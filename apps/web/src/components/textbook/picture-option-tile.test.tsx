// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PictureOptionTile } from './picture-option-tile';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/components/tokenized-text', () => ({
  // The real `TokenSpan` stops a token's click from reaching a control around it; the mock
  // does the same so the tile tests exercise that contract.
  TokenizedText: ({ text }: { text: string }) => (
    <span data-tokenized="" onClick={(e) => e.stopPropagation()}>
      {text}
    </span>
  ),
}));

const item = { letter: 'B', label: '请在安全白线内通行', image: 'tblt-hsk4/u06/a2-b.jpg' };

/**
 * The caption is the exercise's vocabulary, and the picture is the answer.
 *
 * The whole tile is the pick control — picture, letter and the space around them — so a
 * student does not have to hit the image. The caption is tokenized, and a token's click
 * stops at the token, so looking a word up never answers with that picture.
 */
describe('a picture option tile', () => {
  it('tokenizes its caption so a student can look the words up', () => {
    render(<PictureOptionTile item={item} onPick={vi.fn()} />);
    const caption = document.querySelector('[data-tokenized]');
    expect(caption?.textContent).toBe(item.label);
  });

  it('keeps a look-up from answering, even though the caption is inside the control', () => {
    const onPick = vi.fn();
    render(<PictureOptionTile item={item} onPick={onPick} />);
    const button = document.querySelector('button[aria-label]')!;
    const caption = document.querySelector('[data-tokenized]')!;

    // The caption is inside the card, so the whole option is one tap target…
    expect(button.contains(caption)).toBe(true);
    // …but a token stops the click, and the label is still the control's accessible name.
    expect(button.getAttribute('aria-label')).toBe('B. 请在安全白线内通行');

    caption.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPick).not.toHaveBeenCalled();
  });

  it('picks when the tile is tapped — the picture, the letter or the space around them', () => {
    const onPick = vi.fn();
    render(<PictureOptionTile item={item} onPick={onPick} />);
    const button = document.querySelector('button[aria-label]') as HTMLButtonElement;
    // The picture, the letter and the padding all live inside this one control.
    expect(button.querySelector('img')).not.toBeNull();
    expect(button.textContent).toContain('B');
    expect(button.contains(document.querySelector('[data-tokenized]'))).toBe(true);

    button.click();
    expect(onPick).toHaveBeenCalledWith('B');
  });

  it('marks the tile the current answer names, on the control itself', () => {
    render(<PictureOptionTile item={item} selected onPick={vi.fn()} />);
    const button = document.querySelector('button[aria-label]')!;
    expect(button.getAttribute('aria-pressed')).toBe('true');
    // The border and tint are on the card that holds the picture, the letter and the caption.
    expect(button.className).toContain('border-primary');
  });
});

/**
 * The picture is shown whole, never cropped: the sets mix aspect ratios (a wide plane, a
 * tall scooter), and `object-cover` turned one into a different picture from the one the
 * answer names (SPEC-095 § Picture choices).
 */
it('shows the whole picture, never a cropped one', () => {
  render(<PictureOptionTile item={item} onPick={vi.fn()} />);
  const img = document.querySelector('img')!;
  expect(img.className).toContain('object-contain');
  expect(img.className).not.toContain('object-cover');
});

/**
 * The printed reference grid (E ➊/➋) shows the same picture and caption but has nothing to
 * choose, so it is not a control: a disabled button would announce an action that cannot
 * happen, and the caption must stay tappable for the dictionary either way.
 */
it('renders a reference tile with no control at all', () => {
  render(<PictureOptionTile item={item} interactive={false} />);
  expect(document.querySelector('button')).toBeNull();
  expect(document.querySelector('[data-tokenized]')?.textContent).toBe(item.label);
});

/**
 * A word option (B ➋'s 快 / 免费Wi-Fi / 充电口 / 新) has no picture to pick, so the tile
 * itself is the control and the word is tokenized inside it. That is what removes the
 * second border the letter chip used to draw: the outer tile is the only one left
 * (SPEC-095 § Banks).
 */
describe('a word option with no picture', () => {
  const word = { letter: '快', label: '' };

  it('draws one border, and the word is the tile’s own tokenized content', () => {
    render(<PictureOptionTile item={word} onPick={vi.fn()} />);

    const button = document.querySelector('button[aria-label="快"]')!;
    const caption = document.querySelector('[data-tokenized]')!;

    expect(caption.textContent).toBe('快');
    expect(button.contains(caption)).toBe(true);
    // No bordered chip inside the tile: the token is directly in the card, and the card's
    // border is the one the student sees.
    expect(button.querySelectorAll('[class*="border"]')).toHaveLength(0);
    expect(button.className).toContain('border-border');
  });

  it('keeps a labeled word option’s letter as a marker, not a second bordered chip', () => {
    const labeled = { letter: 'A', label: '高速动车组列车' };
    render(<PictureOptionTile item={labeled} onPick={vi.fn()} />);

    const button = document.querySelector('button[aria-label="A. 高速动车组列车"]')!;
    expect(button.contains(document.querySelector('[data-tokenized]'))).toBe(true);
    expect(button.textContent).toContain('A');
    expect(button.querySelectorAll('[class*="border"]')).toHaveLength(0);
  });

  it('picks from the tile, but a tap on the word is a look-up and does not answer', () => {
    const onPick = vi.fn();
    render(<PictureOptionTile item={word} onPick={onPick} />);

    const button = document.querySelector('button[aria-label="快"]') as HTMLButtonElement;
    const caption = document.querySelector('[data-tokenized]')!;

    caption.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPick).not.toHaveBeenCalled();

    button.click();
    expect(onPick).toHaveBeenCalledWith('快');
  });

  it('keeps the words lookable in a read-only dialog, where the pick is ignored', () => {
    const onPick = vi.fn();
    render(<PictureOptionTile item={word} disabled onPick={onPick} />);

    const button = document.querySelector('button[aria-label="快"]') as HTMLButtonElement;
    // `aria-disabled`, not the `disabled` attribute: a disabled button would swallow the
    // token's click in a worked-example dialog, making the option's own word unlookupable.
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('[data-tokenized]')).not.toBeNull();

    button.click();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('is not a control on the printed reference grid', () => {
    render(<PictureOptionTile item={word} interactive={false} />);
    expect(document.querySelector('button')).toBeNull();
    expect(document.querySelector('[data-tokenized]')?.textContent).toBe('快');
  });
});
