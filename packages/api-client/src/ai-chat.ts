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

    let finalSegments: AiChatSegment[] = [];
    let finalTitle: string | null = input.opener ? null : title;
    let finalAvatar: AiChatAvatar | null = input.opener ? null : avatar;
    let finalError: string | null = null;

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
    let eventError: string | null = null;

    const diagnostics = await streamSseJson({
      url: `${baseURL}/ai-chat/conversations/${input.conversationId}/messages`,
      body,
      signal: controller.signal,
      headers: optionsRef.current.headers,
      fetchImpl: optionsRef.current.fetchImpl,
      onEvent: (event) => {
        if (typeof event.s === 'string') {
          if (event.s === 'dialogue' || event.s === 'narration') {
            finalSegments = [...finalSegments, { type: event.s, text: '' }];
            setSegments(finalSegments);
          }
          return;
        }
        if (typeof event.t === 'string') {
          if (finalSegments.length === 0) {
            finalSegments = [{ type: 'dialogue', text: event.t }];
          } else {
            const next = finalSegments.slice();
            const last = next[next.length - 1];
            if (!last) next.push({ type: 'dialogue', text: event.t });
            else next[next.length - 1] = { ...last, text: last.text + event.t };
            finalSegments = next;
          }
          setSegments(finalSegments);
          return;
        }
        if (typeof event.title === 'string') {
          finalTitle = event.title;
          setTitle(event.title);
          return;
        }
        if (event.avatar && typeof event.avatar.row === 'number' && typeof event.avatar.col === 'number') {
          finalAvatar = { row: event.avatar.row, col: event.avatar.col };
          setAvatar(finalAvatar);
          return;
        }
        if (typeof event.e === 'string') {
          eventError = event.e;
          finalError = event.e;
          setError(event.e);
        }
      },
    });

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
    if (!diagnostics.aborted && diagnostics.error && !eventError) {
      finalError = diagnostics.error;
      setError(diagnostics.error);
    }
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
