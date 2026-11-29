/**
 * Pure helpers for AI Chat (SPEC-115) — shared by web and mobile.
 *
 * The render layer is separate per ADR-0003; this module only owns limits,
 * fallback labels, mirror bookkeeping and the avatar-sheet geometry.
 */
import type {
  AiChatConversation,
  AiChatMirrorConversation,
  AiChatMessage,
  AiChatSegment,
} from '@langplayer/shared';

// ── Limits ────────────────────────────────────────────────────────────────

export const MAX_SITUATION_CHARS = 1200;
/** Shortest situation the create route accepts (the auto-fill route takes a seed). */
export const MIN_SITUATION_CHARS = 10;
/** Auto-fill only rejects an empty field, so a 2-character CJK seed is valid. */
export const MIN_AUTOFILL_SITUATION_CHARS = 1;
/** The auto-fill button disables with fewer than this many chars left before the cap. */
export const AUTOFILL_SITUATION_RESERVE = 80;
export const MAX_ROLE_CHARS = 100;
export const MAX_MESSAGE_CHARS = 1000;
export const MAX_MESSAGES_PER_CONVERSATION = 500;
/** Prior messages sent to the model on each turn. */
export const MAX_HISTORY_TURNS = 30;
/** Words the Auto-fill more details call may add. */
export const MAX_AUTOFILL_WORDS = 100;
/** Segments the server parser keeps per assistant turn. */
export const MAX_REPLY_SEGMENTS = 8;

// ── Local mirror ──────────────────────────────────────────────────────────

export const AI_CHAT_MIRROR_VERSION = 1;
export const MAX_MIRROR_CONVERSATIONS = 50;
export const MAX_MIRROR_MESSAGES = 120;
/** Soft budget for one L2's mirror; oldest conversations are dropped first. */
export const MAX_MIRROR_BYTES = 512 * 1024;

// ── Avatar sheet ──────────────────────────────────────────────────────────

/** 2000×1000 sheet: 20 columns × 10 rows of 100×100 cells. */
export const AI_AVATAR_COLUMNS = 20;
export const AI_AVATAR_ROWS = 10;
export const AI_AVATAR_CELL = 100;
export const AI_AVATAR_WIDTH = 2000;
export const AI_AVATAR_HEIGHT = 1000;

// ── Text helpers ──────────────────────────────────────────────────────────

/** Collapse runs of whitespace and trim; used before length checks. */
export function normalizeChatText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** All visible text of a message, for copy/search; one segment per line. */
export function messageText(message: Pick<AiChatMessage, 'segments'>): string {
  return message.segments
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join('\n');
}

/** Deterministic list/secondary label: "{AI role} · {situation excerpt}". */
export function conversationSubtitle(
  conversation: Pick<AiChatConversation, 'aiRole' | 'situation'>,
  excerptChars = 80,
): string {
  const role = normalizeChatText(conversation.aiRole);
  const subject = normalizeChatText(conversation.situation);
  const excerpt =
    subject.length > excerptChars ? `${subject.slice(0, excerptChars).trimEnd()}…` : subject;
  return role ? `${role} · ${excerpt}` : excerpt;
}

/** Fallback title used when the metadata call fails or returns no title. */
export function fallbackConversationTitle(
  aiRole: string,
  situation: string,
): string {
  const role = normalizeChatText(aiRole);
  const subject = normalizeChatText(situation);
  const excerpt = subject.length > 40 ? `${subject.slice(0, 40).trimEnd()}…` : subject;
  const title = role ? `${role} · ${excerpt}` : excerpt;
  return title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title;
}

// ── Conversation list / mirror ────────────────────────────────────────────

/** Newest activity first; stable for equal timestamps (id desc). */
export function sortConversations<T extends Pick<AiChatConversation, 'id' | 'updatedAt'>>(
  conversations: T[],
): T[] {
  return [...conversations].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

/**
 * The server is authoritative for conversation metadata; local-only rows are
 * dropped (that is how a delete from another device propagates) and cached
 * messages are kept only for conversations the server still lists.
 */
export function mergeConversationLists(
  local: AiChatMirrorConversation[],
  server: AiChatConversation[],
): AiChatMirrorConversation[] {
  const localById = new Map(local.map((conversation) => [conversation.id, conversation]));
  return sortConversations(
    server.map((conversation) => {
      const cached = localById.get(conversation.id);
      return { ...conversation, messages: cached?.messages ?? [] };
    }),
  );
}

/** Cap the mirror by conversation count, message count and approximate bytes. */
export function trimConversationMirror(
  conversations: AiChatMirrorConversation[],
): AiChatMirrorConversation[] {
  const capped = sortConversations(conversations)
    .slice(0, MAX_MIRROR_CONVERSATIONS)
    .map((conversation) => ({
      ...conversation,
      messages: conversation.messages.slice(-MAX_MIRROR_MESSAGES),
    }));

  const out: AiChatMirrorConversation[] = [];
  let bytes = 0;
  for (const conversation of capped) {
    const size = JSON.stringify(conversation).length;
    // Always keep the newest conversation even if it alone exceeds the budget.
    if (out.length > 0 && bytes + size > MAX_MIRROR_BYTES) break;
    bytes += size;
    out.push(conversation);
  }
  return out;
}

// ── Situation auto-fill ───────────────────────────────────────────────────

/**
 * Append generated details to the situation without exceeding the field cap.
 * The client appends (never rewrites); if the joined text would overflow, the
 * addition is cut at the last complete sentence that fits.
 */
export function appendSituationDetails(
  existing: string,
  details: string,
  maxChars = MAX_SITUATION_CHARS,
): string {
  const base = existing.trimEnd();
  const addition = details.trim();
  if (!addition) return existing;

  const joined = base ? `${base} ${addition}` : addition;
  if (joined.length <= maxChars) return joined;

  if (maxChars <= base.length) return existing;
  const cut = joined.slice(0, maxChars);
  const boundary = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? '),
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
  );
  const truncated =
    boundary > base.length ? cut.slice(0, boundary + 1) : cut;
  return truncated.trimEnd();
}

// ── Avatar geometry ───────────────────────────────────────────────────────

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Percentage position of a cell on the 20×10 sheet, for CSS
 * `background-size: 2000% 1000%` + `background-position`.
 */
export function avatarPosition(
  row: number,
  col: number,
): { xPct: number; yPct: number; row: number; col: number } {
  const safeRow = clampInt(row, 1, AI_AVATAR_ROWS);
  const safeCol = clampInt(col, 1, AI_AVATAR_COLUMNS);
  return {
    row: safeRow,
    col: safeCol,
    xPct: ((safeCol - 1) / (AI_AVATAR_COLUMNS - 1)) * 100,
    yPct: ((safeRow - 1) / (AI_AVATAR_ROWS - 1)) * 100,
  };
}

/** Pixel crop of a cell on the derived 2000×1000 sheet. */
export function avatarCrop(
  row: number,
  col: number,
): { x: number; y: number; size: number } {
  const { row: safeRow, col: safeCol } = avatarPosition(row, col);
  return {
    x: (safeCol - 1) * AI_AVATAR_CELL,
    y: (safeRow - 1) * AI_AVATAR_CELL,
    size: AI_AVATAR_CELL,
  };
}

// ── Misc ──────────────────────────────────────────────────────────────────

/** Idempotency key for a student turn; no crypto dependency on Hermes. */
export function newClientMessageId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** True when a message is the hidden student action absorbed by narration. */
export function isAbsorbedAction(
  message: Pick<AiChatMessage, 'role' | 'segments'>,
): boolean {
  return (
    message.role === 'user' &&
    message.segments.length === 1 &&
    message.segments[0]?.type === 'action'
  );
}

/** Join segments into the line protocol the model sees. */
export function serializeAssistantSegments(segments: AiChatSegment[]): string[] {
  return segments.map(
    (segment) => `${segment.type === 'narration' ? 'NARRATION' : 'SAY'}: ${segment.text}`,
  );
}
