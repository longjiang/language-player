'use client';

import type { AiChatMirrorConversation } from '@langplayer/shared';
import { AI_CHAT_MIRROR_VERSION, trimConversationMirror } from '@langplayer/utils';

/** Local mirror keys are per L2 and versioned; the server list replaces them. */
const PREFIX = 'lp:ai-chat:v1:';

function keyFor(l2: string): string {
  return `${PREFIX}${l2}`;
}

function isMirrorConversation(value: unknown): value is AiChatMirrorConversation {
  if (!value || typeof value !== 'object') return false;
  const conversation = value as Partial<AiChatMirrorConversation>;
  return (
    typeof conversation.id === 'string' &&
    typeof conversation.updatedAt === 'number' &&
    Array.isArray(conversation.messages)
  );
}

export function readAiChatMirror(l2: string): AiChatMirrorConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(keyFor(l2));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { version?: unknown; conversations?: unknown };
    if (
      parsed?.version !== AI_CHAT_MIRROR_VERSION ||
      !Array.isArray(parsed.conversations)
    ) {
      return [];
    }
    return trimConversationMirror(parsed.conversations.filter(isMirrorConversation));
  } catch {
    return [];
  }
}

export function writeAiChatMirror(
  l2: string,
  conversations: AiChatMirrorConversation[],
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      keyFor(l2),
      JSON.stringify({
        version: AI_CHAT_MIRROR_VERSION,
        conversations: trimConversationMirror(conversations),
      }),
    );
  } catch {
    /* quota / privacy mode: the server remains the source of truth */
  }
}

/** Logout / account deletion: drop every L2's mirror. */
export function clearAiChatMirrors(): void {
  if (typeof window === 'undefined') return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    /* best effort */
  }
}
