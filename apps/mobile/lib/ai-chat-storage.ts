import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AiChatMirrorConversation } from '@langplayer/shared';
import { AI_CHAT_MIRROR_VERSION, trimConversationMirror } from '@langplayer/utils';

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
