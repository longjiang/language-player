import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AiChatDraft, AiChatMirrorConversation } from '@langplayer/shared';
import { AI_CHAT_MIRROR_VERSION, trimConversationMirror } from '@langplayer/utils';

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

export async function readAiChatMirror(l2: string): Promise<AiChatMirrorConversation[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(l2));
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

export async function writeAiChatMirror(
  l2: string,
  conversations: AiChatMirrorConversation[],
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      keyFor(l2),
      JSON.stringify({
        version: AI_CHAT_MIRROR_VERSION,
        conversations: trimConversationMirror(conversations),
      }),
    );
  } catch {
    /* quota / unavailable: the server remains authoritative */
  }
}

/** A transient draft for "New chat with these details" (not synced across devices). */
export async function writeAiChatDraft(draft: AiChatDraft): Promise<void> {
  try {
    await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable: the form simply opens empty */
  }
}

export async function readAiChatDraft(
  l1Code: string,
  l2Code: string,
): Promise<AiChatDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_KEY);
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

export async function clearAiChatDraft(): Promise<void> {
  try {
    await AsyncStorage.removeItem(DRAFT_KEY);
  } catch {
    /* best effort */
  }
}
