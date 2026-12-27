import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsV2, normalizeSettingsV2, overlaySettings, type SettingsChange, type SettingsV2 } from '@langplayer/shared';

const api = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../src/auth', () => ({ authorizedFetch: api.fetch }));
vi.mock('../src/i18n', () => ({ log: vi.fn(), logwarn: vi.fn() }));

let storage: Record<string, any>;
let listeners: Set<(changes: Record<string, any>, area: string) => void>;
let remote: Record<string, SettingsV2 | null>;
const voiceId = '11111111-1111-4111-8111-111111111111';
const account = (id: string) => ({ userId: id, token: 'test-token' });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const response = (settings_v2: unknown) => ({ ok: true, json: async () => ({ settings_v2 }) });
const failed = { ok: false };
function richSettings() {
  const s = normalizeSettingsV2(createSettingsV2('es'));
  s.ts = '2026-12-27T07:01:50.634Z';
  s.review.dailyNewLimit = 200;
  s.tokenizedText.quickGloss = false;
  s.l2.es!.speech.readerVoiceId = voiceId;
  s.l2.es!.speech.voiceURI = 'SpanishVoice';
  for (const code of ['en', 'ja', 'zh', 'fr', 'ko', 'it']) s.l2[code] = clone(s.l2.es!);
  return s;
}
function applyPatch(owner: string, body: string) {
  const changes: SettingsChange[] = JSON.parse(body).changes;
  const settings_v2 = overlaySettings(remote[owner] ?? createSettingsV2(), changes);
  remote[owner] = settings_v2;
  return { ok: true, json: async () => ({
    settings_v2, outcomes: changes.map(c => ({ ...c, status: 'applied' })),
  }) };
}
const writes = () => api.fetch.mock.calls.filter(c => c[1]?.method === 'PATCH');
const pending = (owner = 'a') => storage[`lp_settings_pending:${owner}`] ?? [];
async function changeAuth(id: string | null) {
  const previous = storage.lpv_auth;
  storage.lpv_auth = id ? account(id) : undefined;
  for (const listener of listeners) listener({ lpv_auth: { oldValue: previous, newValue: storage.lpv_auth } }, 'local');
  await Promise.resolve();
}
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-27T07:06:45.000Z'));
  api.fetch.mockReset();
  storage = { lpv_auth: account('a'), l2Language: 'ja' };
  listeners = new Set();
  remote = { a: richSettings(), b: createSettingsV2('fr') };
  vi.stubGlobal('chrome', { storage: {
    local: {
      get: vi.fn(async (keys: string | string[]) => Object.fromEntries(
        (typeof keys === 'string' ? [keys] : keys).filter(k => storage[k] !== undefined).map(k => [k, clone(storage[k])]),
      )),
      set: vi.fn(async (values: Record<string, unknown>) => {
        const changes = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { oldValue: storage[k], newValue: v }]));
        Object.assign(storage, clone(values));
        for (const listener of listeners) listener(changes, 'local');
      }),
    },
    onChanged: {
      addListener: (f: typeof listeners extends Set<infer T> ? T : never) => { listeners.add(f); },
      removeListener: (f: typeof listeners extends Set<infer T> ? T : never) => { listeners.delete(f); },
    },
  } });
  vi.stubGlobal('crypto', { randomUUID: (() => { let n = 0; return () => `edit-${++n}`; })() });
  api.fetch.mockImplementation(async (_url, init, owner, onDispatch) => {
    if (storage.lpv_auth?.userId !== owner || (onDispatch && !onDispatch())) return null;
    if (init?.method === 'PATCH') {
      return applyPatch(owner, init.body);
    }
    return response(remote[owner] ?? null);
  });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('extension settings hydration safety (SPEC-135)', () => {
  it('never uploads newer migratory/default cache over the existing cloud account', async () => {
    storage.showGlossSaved = true;
    // Actual first-run legacy migration, now epoch-stamped.
    const { loadSettings, hydrateSettings } = await import('../src/settings-v2');
    const local = await loadSettings();
    expect(local.ts).toBe(new Date(0).toISOString());
    expect(local.review.dailyNewLimit).toBe(20);
    const stale = createSettingsV2('ja');
    stale.ts = '2026-12-27T07:06:45.000Z';
    storage.lp_settings = stale;
    const restored = await hydrateSettings();
    expect(restored.review.dailyNewLimit).toBe(200);
    expect(restored.tokenizedText.quickGloss).toBe(false);
    expect(restored.l2.es?.speech.readerVoiceId).toBe(voiceId);
    expect(Object.keys(restored.l2)).toHaveLength(7);
    expect(storage.showGlossSaved).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it.each([failed, null, { ok: true, json: async () => ({}) }])(
    'does not write on unknown GET, keeps authenticated intents across restart, then reconciles',
    async (failure) => {
      api.fetch.mockResolvedValueOnce(failure);
      const { hydrateSettings, mutateSettings } = await import('../src/settings-v2');
      await hydrateSettings();
      await mutateSettings({ playback: { smoothScroll: true } });
      api.fetch.mockResolvedValueOnce(failure);
      await hydrateSettings();
      expect(writes()).toHaveLength(0);
      expect(pending()).toHaveLength(1);
      expect(storage.extensionPlaybackSettings.smoothScroll).toBe(true);
      // A fresh extension context uses the durable intent queue.
      vi.resetModules();
      const restarted = await import('../src/settings-v2');
      const merged = await restarted.hydrateSettings();
      expect(writes()).toHaveLength(1);
      expect(pending()).toEqual([]);
      expect(merged.playback.smoothScroll).toBe(true);
      expect(merged.review.dailyNewLimit).toBe(200);
      expect(merged.tokenizedText.quickGloss).toBe(false);
      expect(Object.keys(merged.l2)).toHaveLength(7);
      expect(merged.l2.es?.speech.readerVoiceId).toBe(voiceId);
      const sent = JSON.parse(writes()[0]![1].body);
      expect(sent.settings_v2).toBeUndefined();
      expect(sent.changes).toEqual([expect.objectContaining({ path: ['playback', 'smoothScroll'], value: true })]);
      expect(writes()[0]![2]).toBe('a');
    },
  );

  it('creates a missing server record only when an explicit setting is edited', async () => {
    remote.a = null;
    const { hydrateSettings, mutateSettings } = await import('../src/settings-v2');
    await hydrateSettings();
    expect(writes()).toHaveLength(0);
    await mutateSettings({ tokenizedText: { quickGloss: false } });
    await hydrateSettings();
    expect(writes()).toHaveLength(1);
    expect(remote.a?.tokenizedText.quickGloss).toBe(false);
    expect(Object.keys(remote.a!.l2)).toHaveLength(0);
  });

  it('keeps voice identity and independent playback leaves; an unchanged local value is still an explicit choice', async () => {
    const { mutateSettings, hydrateSettings } = await import('../src/settings-v2');
    // Local default is true; cloud is false. Explicit choosing true must win.
    await mutateSettings({ tokenizedText: { quickGloss: true } });
    await mutateSettings({ l2: { es: { speech: { rate: 0.9 } } } });
    await mutateSettings({ playback: { smoothScroll: true } });
    await hydrateSettings();
    expect(remote.a?.review.dailyNewLimit).toBe(200);
    expect(remote.a?.tokenizedText.quickGloss).toBe(true);
    expect(remote.a?.l2.es?.speech).toMatchObject({ readerVoiceId: voiceId, voiceURI: 'SpanishVoice', rate: 0.9 });
    expect(remote.a?.playback.smoothScroll).toBe(true);
    expect(Object.keys(remote.a!.l2)).toHaveLength(7);
  });

  it('keeps failed PATCH and automatically retries with a fresh cloud base', async () => {
    const { mutateSettings, hydrateSettings } = await import('../src/settings-v2');
    await mutateSettings({ playback: { smoothScroll: true } });
    api.fetch.mockImplementationOnce(async () => response(remote.a)).mockResolvedValueOnce(failed);
    await hydrateSettings();
    expect(writes()).toHaveLength(1);
    expect(pending()).toHaveLength(1);
    remote.a!.review.dailyNewLimit = 300;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(writes()).toHaveLength(2);
    expect(pending()).toHaveLength(0);
    expect(remote.a?.review.dailyNewLimit).toBe(300);
    expect(remote.a?.playback.smoothScroll).toBe(true);
  });

  it('retains an intent when PATCH returns 200 without acknowledging the edit', async () => {
    const { mutateSettings, hydrateSettings } = await import('../src/settings-v2');
    await mutateSettings({ playback: { smoothScroll: true } });
    api.fetch.mockImplementationOnce(async () => response(remote.a)).mockResolvedValueOnce({ ok: true });
    await hydrateSettings();
    expect(writes()).toHaveLength(1);
    expect(pending()).toHaveLength(1);
    expect(remote.a?.playback.smoothScroll).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(writes()).toHaveLength(2);
    expect(pending()).toHaveLength(0);
    expect(remote.a?.playback.smoothScroll).toBe(true);
  });

  it('does not upload guest edits or replay a previous account queue on another account', async () => {
    const { mutateSettings, hydrateSettings } = await import('../src/settings-v2');
    await mutateSettings({ tokenizedText: { quickGloss: true } });
    await changeAuth('b');
    await hydrateSettings();
    expect(writes()).toHaveLength(0);
    expect(pending('a')).toHaveLength(1);
    expect(remote.b?.l2.fr).toBeDefined();
    expect(storage.lp_settings_owner).toBe('b');
    await changeAuth(null);
    await mutateSettings({ playback: { smoothScroll: true } });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(writes()).toHaveLength(0);
    await changeAuth('a');
    await hydrateSettings();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]![2]).toBe('a');
    expect(remote.a?.playback.smoothScroll).toBe(false); // guest setting not uploaded
    expect(remote.a?.tokenizedText.quickGloss).toBe(true);
  });

  it('ignores an account response that arrives after another login', async () => {
    const { hydrateSettings, mutateSettings } = await import('../src/settings-v2');
    await mutateSettings({ tokenizedText: { quickGloss: true } });
    let finish!: (value: unknown) => void;
    api.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stale = hydrateSettings();
    await vi.waitFor(() => expect(finish).toBeDefined());
    await changeAuth('b');
    finish(response(remote.a));
    await stale;
    await hydrateSettings();
    expect(writes()).toHaveLength(0);
    expect(storage.lp_settings_owner).toBe('b');
    expect(pending('a')).toHaveLength(1);
  });

  it('acknowledges only in-flight edits and preserves a subsequent explicit edit', async () => {
    const { mutateSettings, hydrateSettings } = await import('../src/settings-v2');
    await mutateSettings({ tokenizedText: { quickGloss: true } });
    let finish!: () => void;
    api.fetch.mockImplementationOnce(async () => response(remote.a)).mockImplementationOnce(
      (_url, init) => new Promise(resolve => {
        finish = () => { resolve(applyPatch('a', init.body)); };
      }),
    );
    const flushing = hydrateSettings();
    await vi.waitFor(() => expect(finish).toBeDefined());
    await mutateSettings({ l2: { es: { speech: { rate: 1.2 } } } });
    finish();
    await flushing;
    expect(pending()).toHaveLength(1);
    expect(storage.lp_settings.l2.es.speech.rate).toBe(1.2);
    await hydrateSettings();
    expect(remote.a?.l2.es?.speech.rate).toBe(1.2);
    expect(remote.a?.tokenizedText.quickGloss).toBe(true);
    expect(pending()).toHaveLength(0);
  });

  it('routes dismissals through the scoped explicit writer and ignores the legacy global promo cache', async () => {
    storage.lpPromoDismissals = { 'browser:old-promo': '2026-12-01' };
    const { dismissPromoForAccount, loadPromoDismissals } = await import('../src/promo-dismissals');
    await dismissPromoForAccount({ id: 'test-promo', scope: 'browser' });
    const dismissed = await loadPromoDismissals();
    expect(dismissed['browser:test-promo']).toBeTruthy();
    expect(dismissed['browser:old-promo']).toBeUndefined();
    expect(remote.a?.review.dailyNewLimit).toBe(200);
    await changeAuth('b');
    expect(await loadPromoDismissals()).toEqual({});
    expect(writes()).toHaveLength(1);
  });
});
