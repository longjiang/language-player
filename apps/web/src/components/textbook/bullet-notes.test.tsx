// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { BulletNotes } from './bullet-notes';

vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
// Translation is its own hook's business; here it is a stand-in that respects the gate.
vi.mock('./use-instruction-translation', () => ({
  useInstructionTranslation: (text: string, _l1: string, _l2: string, enabled: boolean) =>
    enabled ? `EN:${text}` : null,
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

let translationEnabled = true;
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    getL2: () => ({ display: { translation: translationEnabled } }),
  }),
}));

beforeEach(() => {
  translationEnabled = true;
});

const stimulus = {
  kind: 'bulletNotes' as const,
  heading: '直接回答对方问题的话：',
  items: ['下了飞机以后（①）Canada Line。', '你可以办个Compass卡。'],
};

describe('bullet notes', () => {
  it('sets the heading in primary, bold, with its L1 translation beneath', () => {
    const { container } = render(<BulletNotes stimulus={stimulus} />);

    const heading = container.querySelector('h3')!;
    expect(heading.textContent).toBe(stimulus.heading);
    expect(heading.className).toContain('text-primary');
    expect(heading.className).toContain('font-semibold');

    const translation = container.querySelector('h3 + p')!;
    expect(translation.textContent).toBe(`EN:${stimulus.heading}`);
    expect(translation.className).toContain('text-muted-foreground');
  });

  it('gives every statement a speech-bubble bullet and its own tokenized text', () => {
    const { container } = render(<BulletNotes stimulus={stimulus} />);

    const items = [...container.querySelectorAll('li')];
    expect(items).toHaveLength(stimulus.items.length);
    for (const [i, item] of items.entries()) {
      // The bullet is the bubble, in the heading's primary colour.
      expect(item.querySelector('svg')).not.toBeNull();
      expect(item.querySelector('svg')!.getAttribute('class')).toContain('text-primary');
      expect(item.querySelector('[data-tokenized]')?.textContent).toBe(stimulus.items[i]);
    }
  });

  it('shows no translation when the display setting is off', () => {
    translationEnabled = false;
    const { container } = render(<BulletNotes stimulus={stimulus} />);
    expect(container.textContent).not.toContain('EN:');
  });
});
