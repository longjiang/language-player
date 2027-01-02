import { afterEach, expect, it, vi } from 'vitest';
import { handlePublicReviewMcp } from '../../../../../../mcp/src/public-review-server';

afterEach(() => vi.unstubAllGlobals());

it('runs the actual stateless HTTP MCP protocol with an exact scoped relay capability', async () => {
  const token = 'A'.repeat(43);
  const origin = 'https://fixture.invalid/api/mcp/review';
  let active = true;
  const relay = vi.fn(async (_url: string, init: RequestInit) => {
    expect(new Headers(init.headers).get('X-LP-MCP-Capability')).toBe(token);
    expect(new Headers(init.headers).get('Authorization')).toBeNull();
    const data = JSON.parse(String(init.body));
    if (!active) return Response.json({}, { status: 409 });
    if (data.kind === 'status') return Response.json({ active: true });
    if (data.kind === 'revoke') { active = false; return Response.json({ connected: false }); }
    expect(data.kind).toBe('enqueue');
    return Response.json({ pending: false, reply: { ok: true, request: data.request, revision: 'db3d52b0-0826-4e74-b870-f083202327bb', state: { phase: 'front', mode: 'choose' } } });
  });
  vi.stubGlobal('fetch', relay);
  let id = 0;
  const rpc = (method: string, params: unknown, authorization = true, rawBody?: string) =>
    handlePublicReviewMcp(new Request(origin, { method: 'POST', headers: {
      ...(authorization ? { Authorization: 'Bearer ' + token } : {}),
      Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
    }, body: rawBody ?? JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }), 'https://relay.invalid');
  expect((await rpc('tools/list', {}, false)).status).toBe(401);
  expect(relay).not.toHaveBeenCalled();
  expect((await rpc('tools/list', {}, true, 'x'.repeat(25000))).status).toBe(413);
  relay.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  const outage = await rpc('tools/list', {});
  expect(outage.status).toBe(503);
  expect(outage.headers.get('WWW-Authenticate')).toBeNull();
  expect(outage.headers.get('Retry-After')).toBe('2');
  relay.mockResolvedValueOnce(Response.json({code:'browser_offline'},{status:503}));
  const heartbeat=await rpc('tools/list',{});expect(heartbeat.status).toBe(503);expect((await heartbeat.json()).error).toBe('browser_offline');expect(heartbeat.headers.get('WWW-Authenticate')).toBeNull();
  relay.mockResolvedValueOnce(Response.json({code:'expired'},{status:409}));
  const expired=await rpc('tools/list',{});expect(expired.status).toBe(401);expect((await expired.json()).error).toBe('expired');
  relay.mockRejectedValueOnce(new TypeError('offline'));
  expect((await rpc('tools/list', {})).status).toBe(503);
  const init = await (await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } })).json();
  expect(init.result.instructions).toContain('learner');
  const tools = await (await rpc('tools/list', {})).json();
  expect(tools.result.tools).toHaveLength(4);
  for (const guide of [init.result.instructions, ...tools.result.tools
    .filter((tool: {name:string})=>tool.name !== 'disconnect_display')
    .map((tool: {description:string})=>tool.description)]) {
    for (const term of ['pair_display','get_review_card','effectiveMode','kind: "start"','questionStatus ready',
      'Spell','Scrabble','Recall','writePending','resolve','ratingRecommendation','Read-only','stale revision']) {
      expect(guide).toContain(term);
    }
  }
  const paired = await (await rpc('tools/call', { name: 'pair_display', arguments: {} })).json();
  expect(paired.result.structuredContent.mode).toBe('choose');
  const action = await (await rpc('tools/call', { name: 'review_action', arguments: { revision: paired.result.structuredContent.revision, intent: { kind: 'answer', text: 'belt', responseTimeMs: 2000 } } })).json();
  expect(action.result.isError).not.toBe(true);
  await rpc('tools/call', { name: 'disconnect_display', arguments: {} });
  expect((await rpc('tools/list', {})).status).toBe(401);
});
