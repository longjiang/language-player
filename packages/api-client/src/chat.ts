import { streamText } from './stream-text';
import { useState, useRef, useCallback } from 'react';
import { apiClient } from './client';
import { streamSseJson, type SseDiagnostics } from './sse';

/** One turn of the prior conversation sent with a follow-up request. */
export interface StreamHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamState {
  text: string;
  error: string | null;
  loading: boolean;
}

export interface StreamActions {
  /** Start streaming a DeepSeek explanation for the given prompt.
   *  Pass `{ regenerate: true }` to bypass server-side cache and get a fresh
   *  response. Pass `{ messages }` (prior conversation turns) to continue a
   *  multi-turn chat — the server appends this prompt as the new user turn. */
  stream: (prompt: string, options?: { regenerate?: boolean; messages?: StreamHistoryTurn[] }) => Promise<void>;
  /** Reset state and abort any in-flight request. */
  reset: () => void;
  /** Abort the current stream without resetting accumulated text. */
  abort: () => void;
}

/** Per-stream diagnostics reported when a stream call finishes. */
export type StreamDiagnostics = SseDiagnostics;

/**
 * Shared hook for streaming DeepSeek AI explanations via SSE.
 * Uses the apiClient's base URL so it works in both web and mobile.
 *
 * An optional diagnostics callback receives a summary of every completed
 * stream — useful for debugging empty responses without adding app-specific
 * logging to this shared package.
 */
export function useStreamingExplanation(
  onDiagnostics?: (diagnostics: StreamDiagnostics) => void,
  updateIntervalMs = 0,
): StreamState & StreamActions {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const onDiagnosticsRef = useRef(onDiagnostics);
  onDiagnosticsRef.current = onDiagnostics;

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setText('');
    setError(null);
    setLoading(false);
  }, []);

  const abort = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setLoading(false);
  }, []);

  const stream = useCallback(async (prompt: string, options?: { regenerate?: boolean; messages?: StreamHistoryTurn[] }) => {
    abort();
    setLoading(true);
    setError(null);
    setText('');

    const controller = new AbortController();
    controllerRef.current = controller;

    const baseURL = apiClient.instance.defaults.baseURL ?? '';
    const body: Record<string, unknown> = { prompt };
    if (options?.messages && options.messages.length > 0) {
      body.messages = options.messages;
    }
    if (options?.regenerate) {
      body.regenerate = true;
    }

    const output = streamText(setText, updateIntervalMs);
    // Abort fires synchronously before reset or a replacement clears the text.
    controller.signal.addEventListener('abort', output.flush);
    let eventError: string | null = null;
    try {
      const diagnostics = await streamSseJson({
        url: `${baseURL}/chatgpt/stream`,
        body,
        signal: controller.signal,
        onEvent: (event) => {
          if (controllerRef.current !== controller) return;
          if (typeof event.t === 'string') {
            output.append(event.t);
          } else if (typeof event.e === 'string') {
            eventError = event.e;
            setError(event.e);
          }
        },
      });

      // Only the latest stream may touch state. A superseded/aborted stream
      // must not flip loading off while a newer stream is still in flight —
      // doing so re-triggers fetch effects and causes restart cascades.
      if (controllerRef.current !== controller) return;

      output.flush();
      if (!diagnostics.aborted && diagnostics.error && !eventError) {
        setError(diagnostics.error);
      }
      onDiagnosticsRef.current?.(diagnostics);
      setLoading(false);
    } catch (err: any) {
      if (controllerRef.current !== controller) return;
      output.flush();
      if (err?.name !== 'AbortError') {
        setError(err?.message ?? 'Failed to get AI explanation.');
      }
      setLoading(false);
    }
  }, [abort, updateIntervalMs]);

  return { text, error, loading, stream, reset, abort };
}
