// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider, TEXTBOOK_STORAGE_PREFIX } from './task-provider';
import { Roleplay } from './roleplay';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: true } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
vi.mock('./use-instruction-translation', () => ({
  useInstructionTranslation: (text: string) => (text ? `EN:${text}` : null),
}));

const subscription = { isPro: true, loaded: true };
vi.mock('@/providers/subscription-provider', () => ({
  useSubscriptionContext: () => subscription,
}));

// The panel renders AI Chat's own conversation surface; these tests are about the seam, so the
// provider and the conversation view are replaced by markers of what they were given.
vi.mock('@/components/ai-chat/ai-chat-provider', () => ({
  AiChatProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/ai-chat/chat-conversation', () => ({
  ChatConversation: ({
    conversationId,
    embedded,
    onFeedback,
  }: {
    conversationId: string;
    embedded?: boolean;
    onFeedback?: () => void;
  }) => (
    <div>
      <div data-testid="conversation" data-embedded={String(Boolean(embedded))}>
        {conversationId}
      </div>
      {onFeedback && (
        <button data-testid="chat-feedback" onClick={onFeedback}>
          feedback
        </button>
      )}
    </div>
  ),
}));
vi.mock('@/components/ai-chat/chat-pro-gate', () => ({
  ChatProGate: () => <div>pro-gate</div>,
}));

const createAiChatConversation = vi.fn();
const getAiChatConversation = vi.fn();
vi.mock('@langplayer/api-client', () => ({
  createAiChatConversation: (...args: unknown[]) => createAiChatConversation(...args),
  getAiChatConversation: (...args: unknown[]) => getAiChatConversation(...args),
}));
// The report itself is covered by the reader dialog tests; here we assert what the task hands
// it — a chat source with the student's turns — without hitting the network.
vi.mock('@/components/reader/corrective-feedback-dialog', () => ({
  CorrectiveFeedbackDialog: ({ source }: any) => (
    <div data-testid="feedback-dialog">
      {source.kind}:
      {source.turns.filter((turn: { speaker: string }) => turn.speaker === 'student').length}/
      {source.turns.length}
    </div>
  ),
}));

beforeEach(() => {
  window.localStorage.clear();
  createAiChatConversation.mockReset();
  createAiChatConversation.mockResolvedValue({ conversation: { id: 'conv-1' } });
  getAiChatConversation.mockReset();
  getAiChatConversation.mockResolvedValue({
    conversation: { situation: '在火车站买票', studentRole: '乘客', aiRole: '售票员' },
    messages: [
      { id: 'm1', role: 'assistant', createdAt: 1, segments: [{ type: 'narration', text: '火车站里人很多。' }, { type: 'dialogue', text: '你去哪儿？' }] },
      { id: 'm2', role: 'user', createdAt: 2, segments: [{ type: 'action', text: '我拿出钱包。' }, { type: 'dialogue', text: '我去北京。' }] },
    ],
  });
  subscription.isPro = true;
  subscription.loaded = true;
});

async function renderC7(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, 'tblt-hsk4.u06.C.t7');
  if (!task || !book) throw new Error('task C ➐ did not resolve');
  render(
    <TextbookTaskProvider task={task} book={book}>
      <Roleplay stimulus={task.body[0] as never} />
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return { book, task };
}

const buttons = () => [...document.querySelectorAll('button')] as HTMLButtonElement[];
const chatButtons = () =>
  buttons().filter((button) => (button.textContent ?? '').includes('chat_number'));
const fields = () => [...document.querySelectorAll('input')] as HTMLInputElement[];

async function fillRequirements() {
  const answers = ['北京', '上海', '二等座'];
  await act(async () => {
    fields().forEach((input, index) => {
      fireEvent.change(input, { target: { value: answers[index] } });
      // Leaving the field writes at once; the 500 ms pause is not waited on in a test.
      fireEvent.blur(input);
    });
  });
}

describe('六C ➐: the role-play', () => {
  it('prints the three booking questions with their hints', async () => {
    await renderC7();
    const text = document.body.textContent ?? '';
    expect(buttons().some((b) => b.textContent?.includes('action.start_chat_number'))).toBe(true);
    expect(document.body.textContent).toContain('msg.roleplay_fill_requirements');
    for (const phrase of ['你现在在哪里', '你想去哪里', '你希望怎样的座位']) {
      expect(text).toContain(`EN:${phrase}`);
    }
    expect(text).toContain('12306');
  });

  it('keeps Start Chat disabled until all three requirements are answered', async () => {
    await renderC7();
    expect(chatButtons().every((button) => button.disabled)).toBe(true);

    await act(async () => {
      fireEvent.change(fields()[0]!, { target: { value: '北京' } });
      fireEvent.blur(fields()[0]!);
    });
    expect(chatButtons().every((button) => button.disabled)).toBe(true);

    await fillRequirements();
    expect(chatButtons().every((button) => !button.disabled)).toBe(true);
    expect(document.body.textContent).not.toContain('msg.roleplay_fill_requirements');
  });

  it('opens a conversation from the assembled scene and stores its id', async () => {
    const { task } = await renderC7();
    await fillRequirements();

    await act(async () => chatButtons()[0]!.click());

    expect(createAiChatConversation).toHaveBeenCalledWith({
      situation: '你现在在哪里：北京。你想去哪里：上海。你希望怎样的座位：二等座。',
      studentRole: '乘客',
      aiRole: '售票员',
      l1Code: 'en',
      l2Code: 'zh',
    });
    // The chat is AI Chat's: it is shown embedded, and the id is a task response, so closing
    // the panel and reopening the task resumes the same conversation.
    expect(document.querySelector('[data-testid="conversation"]')?.textContent).toBe('conv-1');
    expect(document.querySelector('[data-testid="conversation"]')?.getAttribute('data-embedded')).toBe(
      'true',
    );
    const saved = JSON.parse(
      window.localStorage.getItem(TEXTBOOK_STORAGE_PREFIX + task.id) ?? 'null',
    ) as { responses: Record<string, string> } | null;
    expect(saved?.responses.b4).toBe('conv-1');
    await act(async () => {});
    expect(chatButtons()[0]!.textContent).toContain('action.resume_chat_number');
  });

  it('resumes a stored conversation without creating another', async () => {
    await renderC7();
    await fillRequirements();
    await act(async () => chatButtons()[0]!.click());
    expect(createAiChatConversation).toHaveBeenCalledTimes(1);

    // Close the panel, then press the button again.
    await act(async () => document.querySelector('[aria-label="action.close"]')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    ));
    expect(document.querySelector('[data-testid="conversation"]')).toBeNull();

    await act(async () => chatButtons()[0]!.click());
    expect(createAiChatConversation).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="conversation"]')?.textContent).toBe('conv-1');
  });

  it('reports on the open conversation from the composer, student turns only', async () => {
    await renderC7();
    await fillRequirements();
    await act(async () => chatButtons()[0]!.click());

    // The report is offered inside the conversation, next to Say/Do.
    const feedback = document.querySelector('[data-testid="chat-feedback"]') as HTMLButtonElement;
    expect(feedback).toBeTruthy();
    await act(async () => feedback.click());

    expect(getAiChatConversation).toHaveBeenCalledWith('conv-1');
    // 2 student turns (action + dialogue) out of 4 total: the AI turns are context.
    expect(document.querySelector('[data-testid="feedback-dialog"]')?.textContent).toBe('chat:2/4');
  });

  it('shows the Pro gate instead of creating a conversation for a free user', async () => {
    subscription.isPro = false;
    await renderC7();
    await fillRequirements();

    await act(async () => chatButtons()[0]!.click());

    expect(createAiChatConversation).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('pro-gate');
  });

  it('offers Retry when creation fails, without storing an id', async () => {
    createAiChatConversation.mockRejectedValueOnce(new Error('network'));
    const { task } = await renderC7();
    await fillRequirements();

    await act(async () => chatButtons()[0]!.click());

    expect(document.body.textContent).toContain('msg.ai_chat_start_failed');
    const saved = JSON.parse(
      window.localStorage.getItem(TEXTBOOK_STORAGE_PREFIX + task.id) ?? 'null',
    ) as { responses: Record<string, string> } | null;
    expect(saved?.responses.b4).toBe('');

    await act(async () => {
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent === 'action.retry')!
        .click();
    });
    expect(createAiChatConversation).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-testid="conversation"]')?.textContent).toBe('conv-1');
  });
});
