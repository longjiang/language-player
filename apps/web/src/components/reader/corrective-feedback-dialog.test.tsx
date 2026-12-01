// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';

/**
 * The corrective-feedback dialog's rendering and wiring (SPEC-122).
 *
 * The transport is mocked: this is about what the student sees for a given
 * report — the three sections, the chip hand-off to the SPEC-121 dialog, the
 * "no match" fallback, and the empty/error states. The matching itself is
 * covered by `packages/utils/src/corrective-feedback.test.ts`.
 */

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/lib/language-data', () => ({
  languageName: (code: string) => (code === 'zh' ? 'Chinese' : 'English'),
}));
vi.mock('@/lib/corrective-feedback', () => ({ generateCorrectiveFeedback: vi.fn() }));
vi.mock('@/components/grammar/use-grammar-item', () => ({
  useGrammarItem: () => ({ id: '25', title: '动态助词 了' }),
}));
vi.mock('@/components/markdown-explanation', () => ({
  MarkdownExplanation: ({ text }: { text: string }) => <span data-markdown="">{text}</span>,
}));
vi.mock('@/components/reader/feedback-word-card', () => ({
  FeedbackWordCard: ({ item }: { item: { word: string; suggestion: string } }) => (
    <div data-word-card="">
      {item.suggestion}
      <span>{item.word}</span>
    </div>
  ),
}));
vi.mock('@/components/grammar/grammar-point-dialog', () => ({
  GrammarPointDialog: ({ row, extraExamples }: { row: unknown; extraExamples: string[] }) =>
    row ? (
      <div data-testid="grammar-dialog">
        {extraExamples.join('|')}
      </div>
    ) : null,
}));

import { generateCorrectiveFeedback } from '@/lib/corrective-feedback';
import { CorrectiveFeedbackDialog } from './corrective-feedback-dialog';

const mockedGenerate = vi.mocked(generateCorrectiveFeedback);

const report = {
  truncated: false,
  feedback: {
    overall: 'A clear story with good structure.',
    grammar: [
      {
        quote: '讲一个故事了',
        correction: '讲了一个故事',
        explanation: 'The 了 belongs after the verb.',
        grammarHint: '动态助词 了',
        itemId: '25',
        itemTitle: '动态助词 了',
      },
      {
        quote: '靠别人来做',
        correction: '靠别人做',
        explanation: '靠 already carries the meaning.',
        grammarHint: '介词 靠',
        itemId: null,
        itemTitle: null,
      },
    ],
    vocabulary: [
      {
        quote: '依靠性很强',
        correction: '依赖性很强',
        word: '依靠性',
        suggestion: '依赖性',
        reason: '依赖性 is the standard term.',
      },
    ],
  },
};

const longText = '这是学生写的一段中文。'.repeat(10);

beforeEach(() => {
  vi.clearAllMocks();
  mockedGenerate.mockResolvedValue(report);
});

describe('CorrectiveFeedbackDialog', () => {
  it('renders the three sections and the matched chip', async () => {
    render(<CorrectiveFeedbackDialog open onOpenChange={() => {}} source={{ kind: 'text', text: longText }} />);

    await waitFor(() => expect(document.body.textContent).toContain('A clear story with good structure.'));
    const body = document.body.textContent ?? '';

    expect(body).toContain('label.overall_feedback');
    expect(body).toContain('label.grammar_issues');
    expect(body).toContain('label.word_choice');
    expect(body).toContain('讲一个故事了');
    expect(body).toContain('讲了一个故事');
    expect(body).toContain('25');
    expect(body).toContain('动态助词 了');
    // The unmatched issue says so instead of showing a wrong chip.
    expect(body).toContain('msg.no_grammar_matches');
    // Word choice lists the issues first, then the savable dictionary grid.
    expect(body).toContain('依靠性');
    expect(body).toContain('依赖性');
    expect(body).toContain('依赖性 is the standard term.');
    expect(body).toContain('label.vocabulary');
    expect(document.querySelector('[data-word-card]')).toBeTruthy();
  });

  it('opens the SPEC-121 dialog with the student sentence as a custom example', async () => {
    render(<CorrectiveFeedbackDialog open onOpenChange={() => {}} source={{ kind: 'text', text: longText }} />);
    await waitFor(() => expect(document.body.textContent).toContain('动态助词 了'));

    fireEvent.click(
      [...document.querySelectorAll('button')].find((button) =>
        (button.textContent ?? '').includes('动态助词 了'),
      )!,
    );

    await waitFor(() => expect(document.body.textContent).toContain('讲一个故事了'));
    expect(document.querySelector('[data-testid="grammar-dialog"]')).toBeTruthy();
  });

  it('shows the too-short state without calling the model', async () => {
    render(<CorrectiveFeedbackDialog open onOpenChange={() => {}} source={{ kind: 'text', text: '短。' }} />);
    await waitFor(() => expect(document.body.textContent).toContain('msg.feedback_too_short'));
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('shows the failure state with a regenerate action', async () => {
    mockedGenerate.mockRejectedValue(new Error('boom'));
    render(<CorrectiveFeedbackDialog open onOpenChange={() => {}} source={{ kind: 'text', text: longText }} />);
    await waitFor(() => expect(document.body.textContent).toContain('msg.feedback_failed'));
    expect(document.body.textContent).toContain('action.regenerate');
  });

  it('shows the truncation notice when the note was capped', async () => {
    mockedGenerate.mockResolvedValue({ ...report, truncated: true });
    render(<CorrectiveFeedbackDialog open onOpenChange={() => {}} source={{ kind: 'text', text: longText }} />);
    await waitFor(() => expect(document.body.textContent).toContain('msg.feedback_truncated'));
  });

  it('does not generate while closed', () => {
    render(<CorrectiveFeedbackDialog open={false} onOpenChange={() => {}} source={{ kind: 'text', text: longText }} />);
    expect(mockedGenerate).not.toHaveBeenCalled();
  });
});
