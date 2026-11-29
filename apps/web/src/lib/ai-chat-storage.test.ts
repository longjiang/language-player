// @vitest-environment jsdom
/**
 * SPEC-115 — the transient new-chat draft behind "New chat with these details".
 * It is scoped to the current L1/L2 and cleared as soon as the form reads it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAiChatDraft,
  readAiChatDraft,
  writeAiChatDraft,
} from './ai-chat-storage';

const DRAFT = {
  l1Code: 'en',
  l2Code: 'zh',
  situation: 'A ticket hall near Shanghai Hongqiao.',
  studentRole: 'a traveller',
  aiRole: 'a ticket clerk',
};

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('AI Chat draft storage', () => {
  it('round-trips a draft for the matching language pair', () => {
    writeAiChatDraft(DRAFT);
    expect(readAiChatDraft('en', 'zh')).toEqual(DRAFT);
  });

  it('ignores a draft for a different pair', () => {
    writeAiChatDraft(DRAFT);
    expect(readAiChatDraft('en', 'ja')).toBeNull();
    expect(readAiChatDraft('fr', 'zh')).toBeNull();
  });

  it('clears the draft', () => {
    writeAiChatDraft(DRAFT);
    clearAiChatDraft();
    expect(readAiChatDraft('en', 'zh')).toBeNull();
  });

  it('ignores malformed storage', () => {
    window.sessionStorage.setItem('lp:ai-chat:draft:v1', '{"l1Code":"en"');
    expect(readAiChatDraft('en', 'zh')).toBeNull();
  });
});
