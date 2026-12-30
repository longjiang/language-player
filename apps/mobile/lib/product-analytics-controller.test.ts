import { describe, expect, it, vi } from 'vitest';
import {
  createProductAnalyticsController, safeNativeScreen,
  type AnalyticsAdapter, type AnalyticsChoice, type AnalyticsScreen,
} from './product-analytics-controller';

function fixture(initial: AnalyticsChoice = null, configured = true) {
  const calls: string[] = [];
  let choice = initial;
  const sdk: AnalyticsAdapter = {
    setCollection: vi.fn(async enabled => { calls.push('collection:' + enabled); }),
    setConsent: vi.fn(async allowed => { calls.push('consent:' + allowed); }),
    resetData: vi.fn(async () => { calls.push('reset'); }),
    screen: vi.fn(async (name: AnalyticsScreen) => { calls.push('screen:' + name); }),
  };
  const load = vi.fn(async () => { calls.push('load'); return sdk; });
  const storage = {
    read: vi.fn(async () => choice),
    write: vi.fn(async (next: Exclude<AnalyticsChoice, null>) => {
      calls.push('stored:' + next);
      choice = next;
    }),
  };
  const controller = createProductAnalyticsController({ configured, loadAdapter: load, storage });
  return { controller, calls, load, sdk, storage, persisted: () => choice };
}

describe('native V3 analytics policy', () => {
  it('ordinary builds never load SDK or read/write consent', async () => {
    const f = fixture(null, false);
    await f.controller.initialize();
    await f.controller.trackScreen('watch');
    expect(await f.controller.setChoice(true)).toBe(false);
    expect(f.load).not.toHaveBeenCalled();
    expect(f.storage.read).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
  });
  it('initial unset preference denies collection without screen events', async () => {
    const f = fixture();
    await f.controller.initialize();
    await f.controller.trackScreen('watch');
    expect(f.controller.getSnapshot()).toMatchObject({ choice: null, active: false, ready: true });
    expect(f.calls).toEqual(['load', 'collection:false', 'collection:false', 'consent:false']);
  });
  it('only an explicit persisted analytics choice enables screened usage', async () => {
    const f = fixture();
    await f.controller.initialize();
    expect(await f.controller.setChoice(true)).toBe(true);
    await f.controller.trackScreen('watch');
    await f.controller.trackScreen('watch');
    expect(f.persisted()).toBe('granted');
    expect(f.controller.getSnapshot().active).toBe(true);
    expect(f.calls.slice(-4)).toEqual(['stored:granted', 'consent:true', 'collection:true', 'screen:watch']);
  });
  it('revoke disables collection, resets local analytics, and stops events', async () => {
    const f = fixture('granted');
    await f.controller.initialize();
    expect(f.controller.getSnapshot().active).toBe(true);
    expect(await f.controller.setChoice(false)).toBe(true);
    await f.controller.trackScreen('review');
    expect(f.persisted()).toBe('denied');
    expect(f.calls.slice(-4)).toEqual(['collection:false', 'consent:false', 'stored:denied', 'reset']);
    expect(f.controller.getSnapshot().active).toBe(false);
  });
  it('cold Offline Mode suppresses a previously granted choice and re-enable is affirmative only', async () => {
    const f = fixture('granted');
    await f.controller.setOfflineMode(true);
    await f.controller.initialize();
    await f.controller.trackScreen('watch');
    expect(f.calls).not.toContain('collection:true');
    expect(f.controller.getSnapshot()).toMatchObject({ choice: 'granted', active: false, offline: true });
    await f.controller.setOfflineMode(false);
    expect(f.calls).toContain('collection:true');
    expect(f.persisted()).toBe('granted');
  });
  it('active Offline Mode suspends SDK immediately and preserves consent', async () => {
    const f = fixture('granted');
    await f.controller.initialize();
    const suspending = f.controller.setOfflineMode(true);
    expect(f.controller.getSnapshot().active).toBe(false);
    await f.controller.trackScreen('review');
    await suspending;
    expect(f.calls.slice(-2)).toEqual(['collection:false', 'consent:false']);
    expect(f.persisted()).toBe('granted');
  });
  it('failed storage or SDK enable leaves event gate closed', async () => {
    const f = fixture();
    await f.controller.initialize();
    f.storage.write.mockRejectedValueOnce(new Error('synthetic disk failure'));
    expect(await f.controller.setChoice(true)).toBe(false);
    expect(f.controller.getSnapshot()).toMatchObject({ failed: true, active: false });
    await f.controller.trackScreen('watch');
    expect(f.calls).not.toContain('collection:true');
    expect(f.calls).not.toContain('screen:watch');
  });
  it('rapid grant/revoke never emits after the later denial', async () => {
    const f = fixture();
    await f.controller.initialize();
    const grant = f.controller.setChoice(true);
    const revoke = f.controller.setChoice(false);
    await Promise.all([grant, revoke]);
    await f.controller.trackScreen('watch');
    expect(f.controller.getSnapshot()).toMatchObject({ choice: 'denied', active: false, pending: false });
    expect(f.persisted()).toBe('denied');
    expect(f.calls).not.toContain('screen:watch');
  });
  it('offline changes during consent do not cancel persistence or leave pending stuck', async () => {
    const f = fixture();
    await f.controller.initialize();
    const grant = f.controller.setChoice(true);
    const offline = f.controller.setOfflineMode(true);
    await Promise.all([grant, offline]);
    expect(f.persisted()).toBe('granted');
    expect(f.controller.getSnapshot()).toMatchObject({ choice: 'granted', active: false, offline: true, pending: false });
  });
});

describe('native V3 analytics fixed route categories', () => {
  it('does not include dynamic media, document, query, personal text or auth', () => {
    expect(safeNativeScreen(['(tabs)', '(media)', 'watch', '[videoId]'])).toBe('watch');
    expect(safeNativeScreen(['(tabs)', '(reading)', 'epub', 'a-private-file-title'])).toBe('epub');
    expect(safeNativeScreen(['(tabs)', '(vocab)', 'word', 'private-example'])).toBe('dictionary');
    expect(safeNativeScreen(['(tabs)', '(me)', 'settings', 'analytics'])).toBe('settings');
    expect(safeNativeScreen(['password-reset', 'token'])).toBeNull();
    expect(safeNativeScreen(['login'])).toBeNull();
    expect(safeNativeScreen(['(tabs)', '(media)', 'unknown', 'secret'])).toBeNull();
  });
});
