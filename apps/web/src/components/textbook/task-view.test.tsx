// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TaskView } from './task-view';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
// The content is tokenized in the app; this test is about the book loading into the view, so the
// tokenizer is replaced by its text.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

beforeEach(() => window.localStorage.clear());

/**
 * The task page hands `TaskView` the route's **ids**, and the view loads the book.
 *
 * It used to receive the whole book as a prop, which serialised every task — body, answers,
 * transcript — into every task page's client payload (277 KB, and a dev-only RSC stack overflow).
 * The view must still render the task once the book arrives, or the page would trade a crash for
 * an empty screen.
 */
describe('TaskView', () => {
  it('loads the book from the ids and renders the task', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="C" taskId="t5" />);

    // Before the book resolves: the loading state, not an empty page.
    expect(document.body.textContent).toContain('msg.loading');

    // The book is a dynamic import, so it resolves over more than one microtask.
    await waitFor(() => expect(document.body.textContent).toContain('学习对话中一些有用的句型和表达方法'));

    const text = document.body.textContent ?? '';
    // C ➎'s first usage note, i.e. the stimulus actually rendered.
    expect(text).toContain('在根据新的情况做出判断的时候');
    expect(text).not.toContain('msg.loading');
  });

  it('shows the empty state for a task that is not in the book', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="C" taskId="t99" />);

    await waitFor(() => expect(document.body.textContent).toContain('msg.no_results'));
  });

});
