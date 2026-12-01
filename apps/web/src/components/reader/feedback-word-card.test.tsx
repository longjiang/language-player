// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import type { VocabularyIssue } from '@langplayer/utils';

/**
 * The word-choice grid card (SPEC-122).
 *
 * The card's job is to turn a suggestion into a **savable dictionary entry**
 * using the saved-words card. These tests cover which term is looked up, the
 * fallback to the student's own word, and the no-entry state — not the
 * dictionary card's own rendering.
 */

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://flask.test' }));
vi.mock('@/components/dictionary-entry-card', () => ({
  DictionaryEntryCard: ({
    entry,
    saveContext,
  }: {
    entry: { head: string };
    saveContext?: { form: string; text: string };
  }) => (
    <div data-entry="">
      {entry.head}
      <span data-save-form="">{saveContext?.form}</span>
      <span data-save-text="">{saveContext?.text}</span>
    </div>
  ),
}));

import { FeedbackWordCard } from './feedback-word-card';

/** Unique terms per test: the card caches lookups for the session, which is
 *  the behaviour we want in the app but would leak between tests. */
function makeItem(word: string, suggestion: string): VocabularyIssue {
  return {
    quote: `${word}的句子`,
    correction: `${suggestion}的句子`,
    word,
    suggestion,
    reason: '`' + suggestion + '` is more natural.',
  };
}

function mockLookup(map: Record<string, string | null>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { text: string };
      const head = map[body.text];
      return new Response(JSON.stringify({ results: head ? [{ head }] : [] }), { status: 200 });
    }),
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('FeedbackWordCard', () => {
  it('looks up the suggestion and saves that entry', async () => {
    mockLookup({ 胸前甲: '胸前甲' });
    render(<FeedbackWordCard item={makeItem('胸部甲', '胸前甲')} l1Code="en" l2Code="zh" />);

    await waitFor(() => expect(document.querySelector('[data-entry]')?.textContent).toContain('胸前甲'));
    expect(document.querySelector('[data-save-form]')?.textContent).toBe('胸前甲');
    expect(document.querySelector('[data-save-text]')?.textContent).toBe('胸部甲的句子');
  });

  it('falls back to the student’s own word when the suggestion has no entry', async () => {
    mockLookup({ 胸部乙: '胸部乙' });
    render(<FeedbackWordCard item={makeItem('胸部乙', '胸前乙')} l1Code="en" l2Code="zh" />);

    await waitFor(() => expect(document.querySelector('[data-entry]')?.textContent).toContain('胸部乙'));
    expect(document.querySelector('[data-save-form]')?.textContent).toBe('胸部乙');
  });

  it('keeps a card in the grid when neither term has an entry', async () => {
    mockLookup({});
    render(<FeedbackWordCard item={makeItem('胸部丙', '胸前丙')} l1Code="en" l2Code="zh" />);

    await waitFor(() => expect(document.body.textContent).toContain('msg.no_results'));
    expect(document.body.textContent).toContain('胸前丙');
    expect(document.querySelector('[data-entry]')).toBeNull();
  });
});
