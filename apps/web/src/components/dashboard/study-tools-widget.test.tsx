// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({ l2: 'es' }));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: state.l2, name: 'Spanish' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string) => key,
}));
vi.mock('@langplayer/textbooks', () => ({ hasTextbookForL2: () => false }));

import { StudyToolsWidget } from './study-tools-widget';

beforeEach(() => {
  state.l2 = 'es';
});

afterEach(cleanup);

describe('StudyToolsWidget (SPEC-146)', () => {
  it('offers five shortcuts for a word-list L2 and has neither header link nor carousel', () => {
    render(<StudyToolsWidget profileLevel={4} />);
    for (const [name, href] of [
      ['title.dictionary', '/en/es/dictionary'],
      ['title.word_list', '/en/es/word-list'],
      ['title.learning_path', '/en/es/learning-path'],
      ['title.level_test', '/en/es/level-test'],
      ['title.apps', '/get-apps'],
    ]) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href);
    }
    expect(screen.queryByRole('link', { name: 'title.grammar' })).toBeNull();
    expect(screen.queryByRole('link', { name: /dashboard\.open_section/ })).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('CEFR B1')).toBeTruthy();
  });

  it('shows Grammar for Chinese and Apps points to the public page', () => {
    state.l2 = 'zh';
    render(<StudyToolsWidget />);
    expect(screen.getByRole('link', { name: 'title.grammar' }).getAttribute('href')).toBe('/en/zh/grammar');
    expect(screen.getByRole('link', { name: 'title.apps' }).getAttribute('href')).toBe('/get-apps');
  });

  it('keeps the Literary Chinese Word List but hides the Level Test', () => {
    state.l2 = 'lzh';
    render(<StudyToolsWidget />);
    expect(screen.getByRole('link', { name: 'title.word_list' }).getAttribute('href')).toBe('/en/lzh/word-list');
    expect(screen.queryByRole('link', { name: 'title.level_test' })).toBeNull();
  });

  it('omits Word List and Level Test when the shared navigation gate hides them', () => {
    state.l2 = 'sw';
    render(<StudyToolsWidget />);
    expect(screen.getByRole('link', { name: 'title.dictionary' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'title.learning_path' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'title.apps' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'title.grammar' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'title.word_list' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'title.level_test' })).toBeNull();
    // No level was supplied: no level badge is rendered.
    expect(screen.queryByText('CEFR B1')).toBeNull();
  });
});
