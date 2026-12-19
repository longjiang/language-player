import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiChatMirrorConversation } from '@langplayer/shared';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
  },
}));

import { readAiChatMirror, writeAiChatMirror } from './ai-chat-storage';

const chat: AiChatMirrorConversation = {
  id: 'chat-sample',
  l1Code: 'en',
  l2Code: 'es',
  situation: 'At a shop',
  studentRole: 'buyer',
  aiRole: 'clerk',
  title: 'Sample',
  avatar: null,
  createdAt: 100,
  updatedAt: 200,
  messageCount: 1,
  messages: [{
    id: 'first',
    role: 'assistant',
    segments: [{ type: 'dialogue', text: 'Hola' }],
    createdAt: 100,
  }],
};

beforeEach(() => storage.clear());

describe('mobile canonical AI Chat mirror', () => {
  it('opens persisted transcripts only for their owner and language', async () => {
    await writeAiChatMirror('es', 'account-a', [chat]);
    expect(await readAiChatMirror('es', 'account-a')).toEqual([chat]);
    expect(await readAiChatMirror('es', 'account-b')).toBeNull();
    expect(await readAiChatMirror('fr', 'account-a')).toBeNull();
    expect(await readAiChatMirror('es', 'account-b', true)).toBeNull();
  });

  it('treats a server-confirmed empty list differently from a missing mirror', async () => {
    expect(await readAiChatMirror('es', 'account-a')).toBeNull();
    await writeAiChatMirror('es', 'account-a', []);
    expect(await readAiChatMirror('es', 'account-a')).toEqual([]);
  });

  it('reads ownerless legacy messages only in the verified-server merge path', async () => {
    storage.set('lp:ai-chat:v1:es', JSON.stringify({ version: 1, conversations: [chat] }));
    expect(await readAiChatMirror('es', 'account-a')).toBeNull();
    expect(await readAiChatMirror('es', 'account-a', true)).toEqual([chat]);
  });
});
