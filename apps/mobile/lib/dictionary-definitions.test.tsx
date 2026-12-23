// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const layout = vi.hoisted(() => ({ width: 80, fontScale: 1 }));

// React Native's actual layout is exercised on-device; its event contract is
// simulated here with one unit per character. Mount the production components
// and send both resize and duplicate native layout events through their real
// handlers rather than reimplementing their state machines in the test.
vi.mock('react-native', async () => {
  const React = await import('react');
  const { useLayoutEffect, useRef } = React;
  const View = (props: any) => {
    useLayoutEffect(() => {
      props.onLayout?.({ nativeEvent: { layout: { width: layout.width } } });
    }, [props.onLayout, layout.width]);
    return <div aria-hidden={props.accessibilityElementsHidden || undefined}>{props.children}</div>;
  };
  const Text = (props: any) => {
    const ref = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
      if (!props.onTextLayout) return;
      const chars = Array.from(ref.current?.textContent ?? '');
      const lineWidth = Math.max(1, Math.floor(layout.width / layout.fontScale));
      const lines = Array.from({ length: Math.ceil(chars.length / lineWidth) }, (_, i) => ({
        text: chars.slice(i * lineWidth, (i + 1) * lineWidth).join(''),
      }));
      const event = { nativeEvent: { lines } };
      props.onTextLayout(event);
      props.onTextLayout(event); // duplicate native measurement, same probe
    }, [props.onTextLayout, layout.width, layout.fontScale]);
    return <span ref={ref} role={props.accessibilityRole} aria-label={props.accessibilityLabel}
      aria-expanded={props.accessibilityState?.expanded} data-number-of-lines={props.numberOfLines}
      onClick={props.onPress}>{props.children}</span>;
  };
  const Pressable = (props: any) => <button aria-expanded={props.accessibilityState?.expanded}
    onClick={props.onPress}>{props.children}</button>;
  return { View, Text, Pressable, useWindowDimensions: () => ({ width: layout.width, fontScale: layout.fontScale }) };
});

import { DictionaryInlineDefinitions } from '../components/dictionary/DictionaryInlineDefinitions';
import { DictionaryFullDefinitions } from '../components/dictionary/DictionaryFullDefinitions';

afterEach(() => { cleanup(); layout.width = 80; layout.fontScale = 1; });

const CAMPO = ['countryside, country', 'field (large open area)',
  'pitch, (US) field (field on which soccer, rugby or field hockey is played)',
  'course', 'field (domain of knowledge or practice)', 'camp', 'field'];
const PASAR = [
  'to pass, to hand, to slip', 'to happen', 'to pass, to get past, to go past, to go by, to go over, to get through',
  'to spend time', 'to enter a room', 'to go too far, exaggerate',
  ...Array.from({ length: 15 }, (_, i) => `Additional meaning ${i + 7}`),
];

const Inline = ({ definitions }: { definitions: string[] }) => <DictionaryInlineDefinitions
  definitions={definitions} partOfSpeech="verb" moreLabel="Show more" lessLabel="Show less" />;

describe('native dictionary definition disclosure', () => {
  it('keeps all seven campo meanings when they fit, then reserves an inline action upon resize and font scaling', () => {
    const view = render(<Inline definitions={CAMPO} />);
    expect(view.container.textContent).toContain('7\u00a0field');
    expect(view.queryByRole('button')).toBeNull();
    layout.width = 40;
    view.rerender(<Inline definitions={CAMPO} />);
    const more = view.getByRole('button', { name: 'Show more' });
    expect(more.parentElement?.textContent?.length).toBeLessThanOrEqual(3 * layout.width);
    expect(more.parentElement?.getAttribute('data-number-of-lines')).toBe('3');
    fireEvent.click(more);
    expect(view.getByRole('button', { name: 'Show less' }).parentElement?.textContent).toContain('7\u00a0field');
    fireEvent.click(view.getByRole('button', { name: 'Show less' }));
    layout.width = 80;
    layout.fontScale = 2;
    view.rerender(<Inline definitions={CAMPO} />);
    expect(view.getByRole('button', { name: 'Show more' }).parentElement?.textContent?.length).toBeLessThanOrEqual(120);
    layout.fontScale = 1;
    view.rerender(<Inline definitions={CAMPO} />);
    expect(view.queryByRole('button')).toBeNull();
  });

  it('clips genuinely overlong pasar and preserves every meaning through expansion and collapse', () => {
    const view = render(<Inline definitions={PASAR} />);
    const more = view.getByRole('button', { name: 'Show more' });
    expect(more.parentElement?.textContent).toContain('…');
    expect(more.parentElement?.textContent?.length).toBeLessThanOrEqual(3 * layout.width);
    expect(more.parentElement?.textContent).not.toContain('Additional meaning 21');
    fireEvent.click(more);
    expect(view.getByRole('button', { name: 'Show less' }).parentElement?.textContent).toContain('Additional meaning 21');
    fireEvent.click(view.getByRole('button', { name: 'Show less' }));
    expect(view.getByRole('button', { name: 'Show more' })).toBeTruthy();
  });

  it('shows five full detail meanings and lets the user access all 21 in place', () => {
    const view = render(<DictionaryFullDefinitions definitions={PASAR} collapsible partOfSpeech="verb"
      moreLabel="Show more" lessLabel="Show less" />);
    expect(view.getByText('to enter a room')).toBeTruthy();
    expect(view.queryByText('to go too far, exaggerate')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Show more (16)' }));
    expect(view.getByText('Additional meaning 21')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Show less' }));
    expect(view.queryByText('Additional meaning 21')).toBeNull();
  });
});
