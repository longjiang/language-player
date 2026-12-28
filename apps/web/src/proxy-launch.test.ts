import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import proxy from './proxy';
vi.mock('@/lib/launch-homepage-enabled', async (original) => ({ ...await original<typeof import('@/lib/launch-homepage-enabled')>(), launchHomepageEnabled: true }));
vi.mock('@/lib/edge-sample', () => ({ sampleEdgeRequest: vi.fn() }));

describe('SPEC-159 landing interface locale cookie', () => {
  const request = (path: string, cookie: string) =>
    new NextRequest('https://languageplayer.io' + path, { headers: { cookie, 'accept-language': 'en-US,en;q=0.9' } });
  it('keeps an explicitly chosen locale on landing without altering the last learning pair', () => {
    const res = proxy(request('/?landing=1', 'l1=en; l2=ja; NEXT_LOCALE=en; lp_landing_locale=ar'));
    expect(res.cookies.get('NEXT_LOCALE')).toBeUndefined();
    expect(res.headers.get('x-middleware-request-x-lp-landing-locale')).toBe('ar');
    expect(res.cookies.get('l1')).toBeUndefined();
    expect(res.cookies.get('l2')).toBeUndefined();
  });
  it('retains existing learning-pair precedence on non-landing pages', () => {
    expect(proxy(request('/login', 'l1=en; l2=ja; NEXT_LOCALE=en; lp_landing_locale=ar')).cookies.get('NEXT_LOCALE')?.value).toBe('en');
  });
  it('continues deprecated learning-locale cleanup without overwriting the current landing locale', () => {
    const res = proxy(request('/?landing=1', 'l1=sv; l2=ja; NEXT_LOCALE=en; lp_landing_locale=de'));
    expect(res.cookies.get('l1')?.value).toBe('en');
    expect(res.cookies.get('NEXT_LOCALE')).toBeUndefined();
  });
});
