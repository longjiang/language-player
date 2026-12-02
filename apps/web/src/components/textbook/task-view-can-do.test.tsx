// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TaskView } from './task-view';

/**
 * The Can-Do section, end to end through the task page (SPEC-123).
 *
 * The section belongs to the **last task of a lesson** only. A ➍ is that task for lesson A and
 * also carries a Focus on Form chip, which makes it the one page where the two sections meet and
 * their order can be checked; A ➌ is the same lesson with neither.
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
  // The chips fetch their rows from Flask and the translations are generated on the spot; this
  // test is about the section's wiring, and neither service is reachable from a unit test.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
});

describe('Can-Do in a task page (SPEC-123)', () => {
  it('renders the lesson’s statement on its last task', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t4" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('现在总结一下他们的谈话内容'),
    );
    expect(document.body.textContent).toContain('title.can_do');
    // The intro names the lesson, and the card carries the workbook's statement.
    expect(document.body.textContent).toContain('你已经学完了六A！本课的学习目标是：');
    expect(document.body.textContent).toContain('能听懂日常交谈中关于交通出行的问题和介绍。');
  });

  it('renders nothing on a task that does not end its lesson', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t3" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('几个朋友介绍自己都去了哪里'),
    );
    expect(document.body.textContent).not.toContain('title.can_do');
  });

  it('puts the section after Focus on Form and before the task controls', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="A" taskId="t4" />);
    await waitFor(() => expect(document.body.textContent).toContain('title.can_do'));

    const grammar = document.getElementById('focus-on-form-heading');
    const canDo = document.getElementById('can-do-heading');
    const checkAnswers = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'action.check_answers',
    );
    expect(grammar).toBeTruthy();
    expect(canDo).toBeTruthy();
    expect(checkAnswers).toBeTruthy();
    // `compareDocumentPosition` bit 4 = "follows".
    expect(
      grammar!.compareDocumentPosition(canDo!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      canDo!.compareDocumentPosition(checkAnswers!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('renders on another lesson’s last task, which has no grammar chip', async () => {
    render(<TaskView bookId="tblt-hsk4" unitId="u06" lessonId="E" taskId="t4" />);
    await waitFor(() => expect(document.body.textContent).toContain('title.can_do'));
    expect(document.body.textContent).toContain('你已经学完了六E！本课的学习目标是：');
    expect(document.body.textContent).toContain('能写出一段话简单分享自己的出行经历和感受。');
    // E ➍ declares no Focus on Form points, so only the Can-Do section is on the page.
    expect(document.body.textContent).not.toContain('title.focus_on_form');
  });
});
