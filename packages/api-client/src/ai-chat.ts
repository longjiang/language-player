/**
 * AI Chat API client + streaming hook (SPEC-115).
 *
 * CRUD goes through the shared axios client (auth + 401 refresh); the SSE
 * turn goes through `streamSseJson` with the app's `authenticatedFetch`, since
 * streaming bypasses axios.
 */
import { useCallback, useRef, useState } from 'react';
import type {
  AiChatAvatar,
  AiChatConversation,
  AiChatMessage,
  AiChatSegment,
  AiChatSegmentType,
} from '@langplayer/shared';
import { apiClient } from './client';
import { streamSseJson, type SseDiagnostics } from './sse';

export interface AiChatListResponse {
  conversations: AiChatConversation[];
}

export interface AiChatDetailResponse {
  conversation: AiChatConversation;
  messages: AiChatMessage[];
}

export interface CreateAiChatConversationInput {
  situation: string;
  studentRole: string;
  aiRole: string;
  l1Code: string;
  l2Code: string;
}

export interface SituationDetailsInput {
  situation: string;
  l1Code: string;
  l2Code: string;
}

export interface SituationDetailsResponse {
  details: string;
  /** Suggested roles (L1); present only when the model returned them. */
  studentRole?: string | null;
  aiRole?: string | null;
}

export function listAiChatConversations(l2Code: string): Promise<AiChatListResponse> {
  return apiClient.get<AiChatListResponse>('/ai-chat/conversations', {
    params: { l2: l2Code },
  });
}

export function getAiChatConversation(id: string): Promise<AiChatDetailResponse> {
  return apiClient.get<AiChatDetailResponse>(`/ai-chat/conversations/${id}`);
}

export function createAiChatConversation(
  input: CreateAiChatConversationInput,
): Promise<{ conversation: AiChatConversation }> {
  return apiClient.post<{ conversation: AiChatConversation }>(
    '/ai-chat/conversations',
    input,
  );
}

export function deleteAiChatConversation(id: string): Promise<{ deleted: boolean }> {
  return apiClient.delete<{ deleted: boolean }>(`/ai-chat/conversations/${id}`);
}

export function getAiChatSituationDetails(
  input: SituationDetailsInput,
): Promise<SituationDetailsResponse> {
  return apiClient.post<SituationDetailsResponse>(
    '/ai-chat/situation/details',
    input,
  );
}

// ── Streaming ─────────────────────────────────────────────────────────────

export type AiChatFetch = (url: string, init?: RequestInit) => Promise<Response>;

function newClientMessageId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface AiChatStreamOptions {
  /** Web/mobile pass their `authenticatedFetch` so the bearer token is attached. */
  fetchImpl?: AiChatFetch;
  headers?: Record<string, string>;
}

export interface AiChatStreamState {
  segments: AiChatSegment[];
  title: string | null;
  avatar: AiChatAvatar | null;
  error: string | null;
  loading: boolean;
}

export interface AiChatSendInput {
  conversationId: string;
  /** First assistant turn: no student text. */
  opener?: boolean;
  text?: string;
  kind?: 'say' | 'action';
  /** Regenerate the reply to an existing student turn. */
  retry?: boolean;
  /** Required for send/retry; generated when omitted. */
  clientMessageId?: string;
}

export interface AiChatStreamResult {
  diagnostics: SseDiagnostics;
  segments: AiChatSegment[];
  title: string | null;
  avatar: AiChatAvatar | null;
  error: string | null;
}

export interface AiChatStreamActions {
  send: (input: AiChatSendInput) => Promise<AiChatStreamResult>;
  reset: () => void;
  abort: () => void;
}

/**
 * Accumulated state of one streamed turn, updated by `applyAiChatStreamEvent`.
 *
 * `pending` is the segment type opened by a `{ s }` event that has not received
 * any text yet. The server emits `{ s }` for a marker line and only then the
 * text deltas, and it trims empty segments away before persisting — so a reply
 * that ends on a bare `SAY:` would leave the client one empty segment longer
 * than the stored message. Holding the type here until the first delta arrives
 * keeps the streamed segments identical to the persisted ones (SPEC-115 § Stream
 * a turn: the client "cannot drift from the stored shape"), and stops an empty
 * assistant bubble from rendering at the end of a reply.
 */
export interface AiChatStreamEventState {
  segments: AiChatSegment[];
  pending: AiChatSegmentType | null;
  title: string | null;
  avatar: AiChatAvatar | null;
  error: string | null;
}

export function emptyAiChatStreamState(
  title: string | null = null,
  avatar: AiChatAvatar | null = null,
): AiChatStreamEventState {
  return { segments: [], pending: null, title, avatar, error: null };
}

/**
 * Reduce one server SSE event into the turn state. Pure on purpose: the events
 * are produced by `routes/ai_chat.py`, so the same values can be replayed from
 * the contract fixture in tests without mounting React.
 */
export function applyAiChatStreamEvent(
  state: AiChatStreamEventState,
  event: Record<string, any>,
): AiChatStreamEventState {
  if (typeof event.s === 'string') {
    if (event.s === 'dialogue' || event.s === 'narration') {
      // Provisional: the segment only materializes when its first text arrives,
      // so a marker with no text behind it (a reply cut off after `SAY:`)
      // leaves no empty segment — the shape the server persists.
      return { ...state, pending: event.s };
    }
    return state;
  }
  if (typeof event.t === 'string') {
    if (state.pending) {
      return {
        ...state,
        pending: null,
        segments: [...state.segments, { type: state.pending, text: event.t }],
      };
    }
    if (state.segments.length === 0) {
      return { ...state, segments: [{ type: 'dialogue', text: event.t }] };
    }
    const next = state.segments.slice();
    const last = next[next.length - 1]!;
    next[next.length - 1] = { ...last, text: last.text + event.t };
    return { ...state, segments: next };
  }
  if (typeof event.title === 'string') {
    return { ...state, title: event.title };
  }
  if (
    event.avatar &&
    typeof event.avatar.row === 'number' &&
    typeof event.avatar.col === 'number'
  ) {
    return {
      ...state,
      avatar: { row: event.avatar.row, col: event.avatar.col },
    };
  }
  if (typeof event.e === 'string') {
    return { ...state, error: event.e };
  }
  return state;
}

/**
 * The transcript shape the server persists (SPEC-115 § Stream a turn): every
 * segment trimmed, whitespace-only ones gone. The live transcript is finalized
 * the same way when the stream ends, so what the user watched stream is exactly
 * what a reload shows — a reply that ends on a stray space cannot leave an
 * empty bubble behind either.
 */
export function finalizeAiChatSegments(segments: AiChatSegment[]): AiChatSegment[] {
  const out: AiChatSegment[] = [];
  for (const segment of segments) {
    const text = segment.text.trim();
    if (text) out.push({ ...segment, text });
  }
  return out;
}

/**
 * Streams one role-play turn. The server sends typed segment events:
 * `{ s: 'dialogue' | 'narration' }` opens a segment, `{ t }` appends text,
 * `{ title }` / `{ avatar }` arrive after the opener, `{ e }` is terminal.
 */
export function useAiChatStream(
  options: AiChatStreamOptions = {},
): AiChatStreamState & AiChatStreamActions {
  const [segments, setSegments] = useState<AiChatSegment[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<AiChatAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const abort = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setLoading(false);
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setSegments([]);
    setTitle(null);
    setAvatar(null);
    setError(null);
    setLoading(false);
  }, []);

  const send = useCallback(async (input: AiChatSendInput): Promise<AiChatStreamResult> => {
    abort();
    setLoading(true);
    setError(null);
    setSegments([]);
    if (input.opener) {
      setTitle(null);
      setAvatar(null);
    }

    let eventState = emptyAiChatStreamState(
      input.opener ? null : title,
      input.opener ? null : avatar,
    );

    const controller = new AbortController();
    controllerRef.current = controller;

    const clientMessageId = input.clientMessageId ?? newClientMessageId();
    const body: Record<string, unknown> = input.opener
      ? { opener: true }
      : input.retry
        ? {
            retry: true,
            clientMessageId,
            ...(input.text ? { text: input.text, kind: input.kind ?? 'say' } : {}),
          }
        : { text: input.text ?? '', kind: input.kind ?? 'say', clientMessageId };

    const baseURL = apiClient.instance.defaults.baseURL ?? '';

    const diagnostics = await streamSseJson({
      url: `${baseURL}/ai-chat/conversations/${input.conversationId}/messages`,
      body,
      signal: controller.signal,
      headers: optionsRef.current.headers,
      fetchImpl: optionsRef.current.fetchImpl,
      onEvent: (event) => {
        eventState = applyAiChatStreamEvent(eventState, event);
        setSegments(eventState.segments);
        setTitle(eventState.title);
        setAvatar(eventState.avatar);
        if (eventState.error) setError(eventState.error);
      },
    });

    let finalSegments = eventState.segments;
    let finalTitle = eventState.title;
    let finalAvatar = eventState.avatar;
    let finalError = eventState.error;

    finalSegments = finalizeAiChatSegments(finalSegments);

    if (controllerRef.current !== controller) {
      return {
        diagnostics,
        segments: finalSegments,
        title: finalTitle,
        avatar: finalAvatar,
        error: finalError,
      };
    }

    if (!diagnostics.aborted && !finalError) {
      if (!diagnostics.sawDone) {
        finalError = finalSegments.length > 0 ? 'stream_incomplete' : 'empty_reply';
      } else if (finalSegments.length === 0) {
        finalError = 'empty_reply';
      }
      if (finalError) setError(finalError);
    }
    if (!diagnostics.aborted && diagnostics.error && !eventState.error) {
      finalError = diagnostics.error;
      setError(diagnostics.error);
    }
    // Flip the live transcript to the persisted shape before the caller re-reads
    // the conversation, so a dropped marker/space never survives a frame.
    setSegments(finalSegments);
    setLoading(false);
    return {
      diagnostics,
      segments: finalSegments,
      title: finalTitle,
      avatar: finalAvatar,
      error: finalError,
    };
  }, [abort, title, avatar]);

  return { segments, title, avatar, error, loading, send, reset, abort };
}
