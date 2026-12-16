import { afterEach, describe, expect, it, vi } from 'vitest';
import { CapacitorRedirect } from './capacitor-redirect';

vi.mock('react', () => ({ useEffect: (effect: () => void) => effect() }));

afterEach(() => vi.unstubAllGlobals());

function simulate(initial: string, acceptsCookies: boolean, platform = 'ios') {
  let cookie = initial;
  const reload = vi.fn();
  vi.stubGlobal('window', { Capacitor: { getPlatform: () => platform }, location: { reload } });
  vi.stubGlobal('document', {
    get cookie() { return cookie; },
    set cookie(value: string) { if (acceptsCookies) cookie = value.split(';')[0]!; },
  });
  // Simulate the wrapper landing on Next again when the CDN rewrite fails.
  CapacitorRedirect();
  CapacitorRedirect();
  return { cookie, reloads: reload.mock.calls.length };
}

describe('legacy iOS handoff', () => {
  it('reloads exactly once when the cookie persists', () => {
    expect(simulate('other_lp_legacy=1', true)).toEqual({ cookie: 'lp_legacy=1', reloads: 1 });
  });
  it('does not reload when the webview refuses cookies', () => {
    expect(simulate('', false).reloads).toBe(0);
  });
  it('stops when the CDN has already had a chance to route the request', () => {
    expect(simulate('other=1; lp_legacy=1', true).reloads).toBe(0);
  });
  it('tolerates webviews that throw on cookie access', () => {
    const reload = vi.fn();
    vi.stubGlobal('window', { Capacitor: { getPlatform: () => 'ios' }, location: { reload } });
    vi.stubGlobal('document', { get cookie() { throw new Error('Blocked'); } });
    CapacitorRedirect();
    expect(reload).not.toHaveBeenCalled();
  });
  it('leaves other platforms alone', () => {
    expect(simulate('', true, 'web')).toEqual({ cookie: '', reloads: 0 });
  });
});
