// @vitest-environment jsdom
/**
 * SPEC-115 — the new-chat form is the client half of four server rules:
 * the 10-character create minimum, the "only empty is rejected" auto-fill seed,
 * the 80-character reserve below the field cap, and the Pro gate. The shipped
 * bugs were a button enabled for any non-empty text (server 400) and error codes
 * that never reached the UI because the API client dropped Flask's `error` field.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MAX_SITUATION_CHARS } from '@langplayer/utils';
import { readAiChatDraft, writeAiChatDraft } from '@/lib/ai-chat-storage';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
const api = vi.hoisted(() => ({ create: vi.fn(), details: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: (props: { children?: React.ReactNode }) => <>{props.children}</>,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English' },
    l2: { code: 'zh', name: 'Chinese' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: { l2?: string }) =>
    values?.l2 ? `${key}:${values.l2}` : key,
}));
vi.mock('@/lib/logger', () => ({ log: () => {} }));
vi.mock('@langplayer/api-client', () => ({
  createAiChatConversation: (...args: unknown[]) => api.create(...args),
  getAiChatSituationDetails: (...args: unknown[]) => api.details(...args),
}));
// The unified Pro banner (SPEC-134) owns its subscription/auth/sale providers;
// here we only assert which surface and reason the form hands it.
vi.mock('@/components/pro-banner', () => ({
  ProBanner: ({ reason }: { reason?: string }) => (
    <div data-testid="pro-banner">{reason}</div>
  ),
}));

import { NewChatForm } from './new-chat-form';

const SITUATION = 'Buy some shorts at Li-Ning';

function situationField(): HTMLTextAreaElement {
  return screen.getByLabelText('label.situation') as HTMLTextAreaElement;
}

function startButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: /action\.start_chat|msg\.ai_chat_starting/,
  }) as HTMLButtonElement;
}

function autoFillButton(): HTMLButtonElement {
  return screen
    .getByText(/action\.auto_fill_more_details|msg\.ai_chat_auto_fill_adding/)
    .closest('button') as HTMLButtonElement;
}

function fill(
  situation: string,
  studentRole = 'a shopper',
  aiRole = 'a store clerk',
) {
  fireEvent.change(situationField(), { target: { value: situation } });
  fireEvent.change(screen.getByLabelText('label.you_play'), {
    target: { value: studentRole },
  });
  fireEvent.change(screen.getByLabelText('label.ai_plays'), {
    target: { value: aiRole },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('NewChatForm', () => {
  it('disables Start until the server minimum is met', () => {
    render(<NewChatForm />);
    expect(startButton().disabled).toBe(true);

    fill('购物'); // a valid auto-fill seed, too short to create
    expect(startButton().disabled).toBe(true);

    fill('Buy short'); // 9 trimmed chars
    expect(startButton().disabled).toBe(true);

    fill(SITUATION); // 25 chars
    expect(startButton().disabled).toBe(false);
    // The hint names the L2 in the UI language, not its native name.
    expect(screen.getByText('msg.ai_chat_form_hint:Chinese')).toBeTruthy();
  });

  it('enables auto-fill for a two-character CJK seed and appends the details', async () => {
    api.details.mockResolvedValue({ details: 'It is evening in Shanghai.' });
    render(<NewChatForm />);

    fireEvent.change(situationField(), { target: { value: '购物' } });
    expect(autoFillButton().disabled).toBe(false);

    fireEvent.click(autoFillButton());

    await waitFor(() =>
      expect(api.details).toHaveBeenCalledWith({
        situation: '购物',
        l1Code: 'en',
        l2Code: 'zh',
      }),
    );
    await waitFor(() =>
      expect(situationField().value).toBe('购物 It is evening in Shanghai.'),
    );
  });

  it('disables auto-fill when the field is empty or within 80 chars of the cap', () => {
    render(<NewChatForm />);
    expect(autoFillButton().disabled).toBe(true);

    fireEvent.change(situationField(), {
      target: { value: 'x'.repeat(MAX_SITUATION_CHARS - 79) },
    });
    expect(autoFillButton().disabled).toBe(true);

    fireEvent.change(situationField(), {
      target: { value: 'x'.repeat(MAX_SITUATION_CHARS - 80) },
    });
    expect(autoFillButton().disabled).toBe(false);
  });

  it('surfaces situation_full and leaves the field untouched', async () => {
    api.details.mockRejectedValue({ message: 'situation_full' });
    render(<NewChatForm />);

    fireEvent.change(situationField(), { target: { value: '购物' } });
    fireEvent.click(autoFillButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('msg.ai_chat_situation_full');
    expect(situationField().value).toBe('购物');
  });

  it('maps a pro_required create failure to the unified Pro banner', async () => {
    api.create.mockRejectedValue({ message: 'pro_required' });
    render(<NewChatForm />);
    fill(SITUATION);

    fireEvent.click(startButton());

    const banner = await screen.findByTestId('pro-banner');
    expect(banner.textContent).toBe('msg.ai_chat_pro_banner');
    expect(startButton().disabled).toBe(false);
  });

  it('prefills all three fields from a new-chat draft and clears it', async () => {
    writeAiChatDraft({
      l1Code: 'en',
      l2Code: 'zh',
      situation: SITUATION,
      studentRole: 'a traveller',
      aiRole: 'a ticket clerk',
    });
    render(<NewChatForm />);

    await waitFor(() => expect(situationField().value).toBe(SITUATION));
    expect((screen.getByLabelText('label.you_play') as HTMLInputElement).value).toBe(
      'a traveller',
    );
    expect((screen.getByLabelText('label.ai_plays') as HTMLInputElement).value).toBe(
      'a ticket clerk',
    );
    expect(readAiChatDraft('en', 'zh')).toBeNull();
  });

  it('ignores a draft created under a different language pair', async () => {
    writeAiChatDraft({
      l1Code: 'fr',
      l2Code: 'zh',
      situation: SITUATION,
      studentRole: 'a traveller',
      aiRole: 'a ticket clerk',
    });
    render(<NewChatForm />);

    await waitFor(() => expect(api.details).not.toHaveBeenCalled());
    expect(situationField().value).toBe('');
  });

  it('fills only the empty roles from the auto-fill response', async () => {
    api.details.mockResolvedValue({
      details: 'It is evening in Shanghai.',
      studentRole: 'a shopper',
      aiRole: 'a store clerk',
    });
    render(<NewChatForm />);

    fireEvent.change(situationField(), { target: { value: '购物' } });
    fireEvent.click(autoFillButton());

    await waitFor(() =>
      expect((screen.getByLabelText('label.you_play') as HTMLInputElement).value).toBe(
        'a shopper',
      ),
    );
    expect((screen.getByLabelText('label.ai_plays') as HTMLInputElement).value).toBe(
      'a store clerk',
    );
  });

  it('never overwrites roles the student already typed', async () => {
    api.details.mockResolvedValue({
      details: 'It is evening in Shanghai.',
      studentRole: 'a different learner role',
      aiRole: 'a different AI role',
    });
    render(<NewChatForm />);
    fill('购物', 'me', 'you');

    fireEvent.click(autoFillButton());

    await waitFor(() => expect(api.details).toHaveBeenCalled());
    expect((screen.getByLabelText('label.you_play') as HTMLInputElement).value).toBe('me');
    expect((screen.getByLabelText('label.ai_plays') as HTMLInputElement).value).toBe('you');
  });

  it('swaps the two roles', () => {
    render(<NewChatForm />);
    fill(SITUATION, 'a shopper', 'a clerk');

    fireEvent.click(screen.getByRole('button', { name: 'action.swap_roles' }));

    expect((screen.getByLabelText('label.you_play') as HTMLInputElement).value).toBe(
      'a clerk',
    );
    expect((screen.getByLabelText('label.ai_plays') as HTMLInputElement).value).toBe(
      'a shopper',
    );
  });

  it('sends one trimmed create request and only once while pending', async () => {
    let resolveCreate: (value: unknown) => void = () => {};
    api.create.mockReturnValue(
      new Promise((resolve) => {
        resolveCreate = resolve;
      }),
    );
    render(<NewChatForm />);
    fill(`  ${SITUATION}  `, ' a shopper ', ' a clerk ');

    fireEvent.click(startButton());
    fireEvent.click(startButton());

    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledWith({
      situation: SITUATION,
      studentRole: 'a shopper',
      aiRole: 'a clerk',
      l1Code: 'en',
      l2Code: 'zh',
    });

    resolveCreate({ conversation: { id: 'conv-1' } });
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/en/zh/ai-chat/conv-1'),
    );
  });
});
