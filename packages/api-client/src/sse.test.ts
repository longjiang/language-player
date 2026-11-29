import { describe, expect, it, vi } from 'vitest';
import { streamSseJson } from './sse';

function sseResponse(chunks: string[], status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function fetchReturning(response: Response | (() => Promise<Response>)) {
  return vi.fn(async () =>
    typeof response === 'function' ? response() : response,
  ) as unknown as (url: string, init?: RequestInit) => Promise<Response>;
}

describe('streamSseJson', () => {
  it('parses split chunks, text deltas and [DONE]', async () => {
    const events: Record<string, any>[] = [];
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: { prompt: 'hi' },
      fetchImpl: fetchReturning(
        sseResponse([
          'data: {"t":"你"}\n\ndata: {"t":"好"',
          '}\n\ndata: [DONE]\n\n',
        ]),
      ),
      onEvent: (event) => events.push(event),
    });

    expect(events).toEqual([{ t: '你' }, { t: '好' }]);
    expect(diagnostics.sawDone).toBe(true);
    expect(diagnostics.parsedChunks).toBe(2);
    expect(diagnostics.chars).toBe(2);
    expect(diagnostics.aborted).toBe(false);
    expect(diagnostics.error).toBeUndefined();
    expect(diagnostics.httpStatus).toBe(200);
  });

  it('passes typed metadata events through and counts them as skipped', async () => {
    const events: Record<string, any>[] = [];
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: fetchReturning(
        sseResponse([
          'data: {"s":"narration"}\n\n',
          'data: {"t":"hi"}\n\n',
          'data: {"title":"A shop"}\n\n',
          'data: {"avatar":{"row":2,"col":15}}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
      onEvent: (event) => events.push(event),
    });
    expect(events[0]).toEqual({ s: 'narration' });
    expect(events[2]).toEqual({ title: 'A shop' });
    expect(events[3]).toEqual({ avatar: { row: 2, col: 15 } });
    expect(diagnostics.skippedPayloads).toBe(3);
  });

  it('reads the error code from a non-OK JSON body', async () => {
    const onEvent = vi.fn();
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: fetchReturning(
        new Response(JSON.stringify({ error: 'pro_required' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
      onEvent,
    });
    expect(diagnostics.httpStatus).toBe(403);
    expect(diagnostics.error).toBe('pro_required');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('falls back to the HTTP status when the error body is not JSON', async () => {
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: fetchReturning(new Response('nope', { status: 500 })),
      onEvent: vi.fn(),
    });
    expect(diagnostics.error).toBe('HTTP 500');
  });

  it('records an event error', async () => {
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: fetchReturning(sseResponse(['data: {"e":"boom"}\n\n'])),
      onEvent: vi.fn(),
    });
    expect(diagnostics.error).toBe('boom');
  });

  it('tolerates malformed and unrelated lines', async () => {
    const events: Record<string, any>[] = [];
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: fetchReturning(
        sseResponse([
          'event: ping\n\n',
          'data: {oops\n\n',
          'data: {"t":"ok"}\n\n',
        ]),
      ),
      onEvent: (event) => events.push(event),
    });
    expect(diagnostics.malformedLines).toBe(1);
    expect(diagnostics.parsedChunks).toBe(1);
    expect(events).toEqual([{ t: 'ok' }]);
  });

  it('reports an abort without an error', async () => {
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: (async () => {
        throw new DOMException('Aborted', 'AbortError');
      }) as unknown as (url: string, init?: RequestInit) => Promise<Response>,
      onEvent: vi.fn(),
    });
    expect(diagnostics.aborted).toBe(true);
    expect(diagnostics.error).toBeUndefined();
  });

  it('reports a network error message', async () => {
    const diagnostics = await streamSseJson({
      url: 'http://x/stream',
      body: {},
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as unknown as (url: string, init?: RequestInit) => Promise<Response>,
      onEvent: vi.fn(),
    });
    expect(diagnostics.aborted).toBe(false);
    expect(diagnostics.error).toBe('offline');
  });
});
