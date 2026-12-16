import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const start = Date.parse('2026-12-16T19:10:00Z');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.resetModules();
});

async function setup(enabled = true) {
  vi.stubEnv('NEXT_PUBLIC_EDGE_SAMPLE_START', enabled ? new Date(start).toISOString() : '');
  vi.stubEnv('NEXT_PUBLIC_LOG_LEVEL', '1');
  vi.useFakeTimers({ now: start });
  const proxy = (await import('@/proxy')).default;
  const draw = vi.spyOn(Math, 'random').mockReturnValue(0.00999);
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  return { proxy, draw, output };
}

const request = (path: string) => new NextRequest('https://languageplayer.io' + path, {
  headers: { 'user-agent': 'Googlebot confidential', cookie: 'secret=confidential',
    'next-router-prefetch': '1', rsc: '1' },
});

describe('SPEC-144 proxy sampling', () => {
  it('emits a single closed-schema event without raw inputs or response changes', async () => {
    const { proxy, output, draw } = await setup();
    const req = request('/en/ja/explore?token=confidential');
    const res = proxy(req);
    expect(output.mock.calls).toEqual([['[LP Web] [edge-sample] ' + JSON.stringify({
      route: 'explore', asset: 'none', kind: 'rsc', prefetch: true, agent: 'search-bot', decision: 'pass',
    })]]);
    draw.mockReturnValue(0.01);
    const control = proxy(request('/en/ja/explore?token=confidential'));
    expect([...res.headers]).toEqual([...control.headers]);
    expect(output).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['/img/confidential.png', 'pass', 'img'],
    ['/foo/confidential', 'rewrite', 'none'],
    ['/en/zh/saved-words', 'redirect', 'none'],
  ])('handles %s', async (url, decision, asset) => {
    const { proxy, output } = await setup();
    proxy(request(url));
    expect(output).toHaveBeenCalledTimes(1);
    const line = output.mock.calls[0]![0];
    expect(line).not.toContain('confidential');
    expect(line).toContain('"decision":"' + decision + '"');
    expect(line).toContain('"asset":"' + asset + '"');
  });

  it('honors host, global off and both window boundaries', async () => {
    const { proxy, output } = await setup();
    proxy(new NextRequest('https://preview.example.org/'));
    vi.setSystemTime(start - 1);
    proxy(request('/'));
    vi.setSystemTime(start + 7 * 86_400_000);
    proxy(request('/'));
    vi.setSystemTime(start);
    (await import('./logger')).setLogLevel(0);
    proxy(request('/'));
    expect(output).not.toHaveBeenCalled();
  });

  it('defaults off without the deployment opt-in', async () => {
    const { proxy, output } = await setup(false);
    proxy(request('/'));
    expect(output).not.toHaveBeenCalled();
  });
});
