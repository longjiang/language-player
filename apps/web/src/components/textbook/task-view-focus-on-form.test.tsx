// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TaskView } from './task-view';

/**
 * The Focus on Form section, end to end through the task page (SPEC-121).
 *
 * The chip itself is covered in `components/grammar/focus-on-form.test.tsx`; this is about the
 * wiring — that a task which declares `focusOnForm` renders the section at the foot of the page,
 * and a task which does not renders nothing. The book is loaded from the route ids exactly as the
 * real page does, so a broken content link shows up here rather than in a manual pass.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

// jsdom has no media stack, and A ➍ carries recordings.
HTMLMediaElement.prototype.pause = vi.fn();
HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play'];

beforeEach(() => {
  window.localStorage.clear();
  // The chips fetch their rows from Flask; these tests are about the wiring, and the corpus is
  // not reachable from a unit test, so every request is a miss (a chip then renders nothing —
  // its own documented fallback).
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
});

describe('Focus on Form in a task page (SPEC-121)', () => {
  it('renders the section for A ➍, which declares a point', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t4" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('现在总结一下他们的谈话内容'),
    );
    expect(document.body.textContent).toContain('title.focus_on_form');
    // The section explains itself: the instruction is part of the page, not only the chips.
    expect(document.body.textContent).toContain('完成任务时，你注意到下面这些结构了吗？');
  });

  it('puts the section before the task controls, so the buttons stay last', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t4" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('现在总结一下他们的谈话内容'),
    );

    const heading = document.getElementById('focus-on-form-heading');
    const checkAnswers = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'action.check_answers',
    );
    expect(heading).toBeTruthy();
    expect(checkAnswers).toBeTruthy();
    // `compareDocumentPosition` bit 4 = "follows": the button comes after the section.
    expect(
      heading!.compareDocumentPosition(checkAnswers!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('renders no section for A ➌, which declares none', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t3" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('几个朋友介绍自己都去了哪里'),
    );
    expect(document.body.textContent).not.toContain('title.focus_on_form');
  });

  it('renders the section on D ➊, which declares two points', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="D" taskId="t1" />);
    await waitFor(() => expect(document.body.textContent).toContain('title.focus_on_form'));
  });
});
