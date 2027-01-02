import { afterEach, expect, it, vi } from 'vitest';
import { handleStudy } from '../../../../../../mcp/src/study-server';

afterEach(() => vi.unstubAllGlobals());

it('challenges for the detached resource and discovers only granted tools without a live page', async () => {
  const url = 'https://study.example/api/mcp/study';
  const token = 'T'.repeat(43);
  let active = true;
  const upstream = vi.fn(async (endpoint: string, init: RequestInit) => {
    expect(endpoint).toBe('https://api.example/mcp/study/read');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-lp-study-capability')).toBe(token);
    if (!active) return Response.json({}, { status: 401 });
    const body = JSON.parse(String(init.body));
    if (body.kind === 'status')
      return Response.json({ mode: 'agent-only', scopes: ['review.read'], writable: false });
    expect(body).toEqual({ kind: 'card', position: 0 });
    return Response.json({ phase: 'front', position: 0 });
  });
  vi.stubGlobal('fetch', upstream);
  const call = (method: string, params: unknown, credential = token) =>
    handleStudy(
      new Request(url, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + credential,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
      }),
      'https://api.example',
      url,
    );
  const challenge = await call('tools/list', {}, 'short');
  expect(challenge.status).toBe(401);
  expect(challenge.headers.get('WWW-Authenticate')).toContain(url + '/metadata');
  expect(upstream).not.toHaveBeenCalled();
  const list = await (await call('tools/list', {})).json();
  expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
    'study_status',
    'recall_card',
    'reveal_card',
  ]);
  const card = await (
    await call('tools/call', { name: 'recall_card', arguments: { position: 0 } })
  ).json();
  expect(card.result.structuredContent).toEqual({ phase: 'front', position: 0 });
  active = false;
  expect((await call('tools/list', {})).status).toBe(401);
});
