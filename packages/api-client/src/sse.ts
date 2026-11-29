/**
 * Shared Server-Sent Events reader for the AI endpoints (SPEC-115).
 *
 * The explanation chat and the role-play chat both speak SSE but carry
 * different JSON payloads. This module owns the transport (POST, line
 * splitting, `[DONE]`, malformed-line tolerance, HTTP errors, aborts and
 * diagnostics); the callers own the event semantics.
 */

export interface SseDiagnostics {
  /** When the stream call started (epoch ms). */
  startedAt: number;
  /** When the stream call finished (epoch ms). */
  finishedAt: number;
  durationMs: number;
  /** Total characters received in parsed `t` chunks. */
  chars: number;
  /** Number of SSE `data:` lines received. */
  sseLines: number;
  /** Number of `data:` payloads that yielded a text chunk. */
  parsedChunks: number;
  /** Number of `data:` payloads that parsed but had no `t`/`e` field. */
  skippedPayloads: number;
  /** Number of `data:` payloads that failed to parse as JSON. */
  malformedLines: number;
  /** Whether the stream ended with `data: [DONE]`. */
  sawDone: boolean;
  /** HTTP status when known. */
  httpStatus?: number;
  /** Stream/HTTP/event error, if any. */
  error?: string;
  /** True when the caller aborted the request. */
  aborted: boolean;
}

export interface StreamSseJsonOptions {
  url: string;
  body: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Defaults to global `fetch`. Apps pass their authenticated fetch. */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Called for every parsed JSON event (including error events). */
  onEvent: (event: Record<string, any>) => void;
}

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message ?? 'Stream failed');
  }
  return 'Stream failed';
}

function isAbort(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

/**
 * POST a JSON body and read `data: {...}` events until `[DONE]` or EOF.
 * Never throws: failures (including HTTP errors and aborts) are reported in
 * the returned diagnostics, so the caller can distinguish an abort from an
 * error without a second code path.
 */
export async function streamSseJson(
  options: StreamSseJsonOptions,
): Promise<SseDiagnostics> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const startedAt = Date.now();
  let httpStatus: number | undefined;
  let error: string | undefined;
  let aborted = false;
  let chars = 0;
  let sseLines = 0;
  let parsedChunks = 0;
  let skippedPayloads = 0;
  let malformedLines = 0;
  let sawDone = false;

  try {
    const res = await fetchImpl(options.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
      body: JSON.stringify(options.body),
      signal: options.signal,
    });
    httpStatus = res.status;

    if (!res.ok) {
      let code: string | null = null;
      try {
        const body = (await res.json()) as { error?: unknown };
        if (body && typeof body.error === 'string') code = body.error;
      } catch {
        /* non-JSON error body */
      }
      error = code ?? `HTTP ${res.status}`;
    } else {
      const reader = res.body?.getReader();
      if (!reader) {
        error = 'Response has no body';
      } else {
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
            if (!line.startsWith('data:')) continue;
            sseLines += 1;
            const payload = line.slice(5).trimStart();
            if (payload === '[DONE]') {
              sawDone = true;
              continue;
            }
            try {
              const parsed = JSON.parse(payload) as Record<string, any>;
              if (typeof parsed?.t === 'string') {
                parsedChunks += 1;
                chars += parsed.t.length;
              } else if (typeof parsed?.e === 'string') {
                error = parsed.e;
              } else {
                skippedPayloads += 1;
              }
              if (parsed && typeof parsed === 'object') options.onEvent(parsed);
            } catch {
              malformedLines += 1;
            }
          }
        }
      }
    }
  } catch (err) {
    if (isAbort(err)) aborted = true;
    else error = error ?? errorMessage(err);
  }

  const finishedAt = Date.now();
  return {
    startedAt,
    finishedAt,
    durationMs: finishedAt - startedAt,
    chars,
    sseLines,
    parsedChunks,
    skippedPayloads,
    malformedLines,
    sawDone,
    httpStatus,
    error,
    aborted,
  };
}
