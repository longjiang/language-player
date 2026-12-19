'use client';

import type { AiChatDraft, AiChatMirrorConversation } from '@langplayer/shared';
import { AI_CHAT_MIRROR_VERSION, trimConversationMirror } from '@langplayer/utils';

/** Local mirror keys are per L2 and versioned; the server list replaces them. */
const PREFIX = 'lp:ai-chat:v1:';
const DRAFT_KEY = 'lp:ai-chat:draft:v1';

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

/**
 * Read the canonical mirror for this account and language. Ownerless records
 * are only candidates to merge with a verified server list, never offline data.
 */
export function readAiChatMirror(
  l2: string, owner: string, includeLegacy = false,
): AiChatMirrorConversation[] | null {
  if (typeof window === 'undefined') return null;
  if (!owner) return null;
  try {
    const raw = window.localStorage.getItem(keyFor(l2));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: unknown; owner?: unknown; conversations?: unknown };
    if (
      parsed?.version !== AI_CHAT_MIRROR_VERSION ||
      (parsed.owner !== owner && !(includeLegacy && parsed.owner === undefined)) ||
      !Array.isArray(parsed.conversations)
    ) {
      return null;
    }
    return trimConversationMirror(parsed.conversations.filter(isMirrorConversation));
  } catch {
    return null;
  }
}

export function writeAiChatMirror(
  l2: string,
  owner: string,
  conversations: AiChatMirrorConversation[],
): void {
  if (typeof window === 'undefined' || !owner) return;
  try {
    window.localStorage.setItem(
      keyFor(l2),
      JSON.stringify({
        version: AI_CHAT_MIRROR_VERSION,
        owner,
        conversations: trimConversationMirror(conversations),
      }),
    );
  } catch {
    /* quota / unavailable: the server remains authoritative */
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

/** A transient draft for "New chat with these details" (per tab, not synced). */
export function writeAiChatDraft(draft: AiChatDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable: the form simply opens empty */
  }
}

export function readAiChatDraft(l1Code: string, l2Code: string): AiChatDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiChatDraft>;
    if (
      parsed.l1Code !== l1Code ||
      parsed.l2Code !== l2Code ||
      typeof parsed.situation !== 'string' ||
      typeof parsed.studentRole !== 'string' ||
      typeof parsed.aiRole !== 'string'
    ) {
      return null;
    }
    return {
      l1Code,
      l2Code,
      situation: parsed.situation,
      studentRole: parsed.studentRole,
      aiRole: parsed.aiRole,
    };
  } catch {
    return null;
  }
}

export function clearAiChatDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* best effort */
  }
}
