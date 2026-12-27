/**
 * Extension settings in the shared `SettingsV2` schema (SPEC-135 EXT-30).
 *
 * The extension used to keep its own flat keys (`extensionDisplaySettings`,
 * `showPhonetics`, `textSizePx`, …) with no account sync. It now stores the same
 * `SettingsV2` blob web/mobile use, under the same `lp_settings` key, and syncs
 * it through `GET/PATCH /user-settings`. Migration/hydration are read-only on
 * the server; account-scoped explicit leaf edits are reconciled against a
 * confirmed cloud read before any write (SPEC-135, 2026-12-27).
 *
 * Two compatibility layers keep the rest of the extension unchanged:
 *  - **Legacy migration**: on first load the old flat keys are folded into a
 *    `SettingsV2` blob (once), so existing installs keep their preferences.
 *  - **Flat mirror**: every persist (local change or cloud hydrate) rewrites the
 *    flat keys the transcript/page readers consume, so they keep working and a
 *    cloud change lands on every surface through their storage listeners.
 */

import {
  settingsChanges, settingsEditTime, type SettingsChange,
  createSettingsV2,
  normalizeSettingsV2,
  L2_DEFAULTS,
  type SettingsV2,
  type L2Settings,
} from '@langplayer/shared';
import { fetchSettingsBlob, patchSettingsFields } from './user-settings';
import { log, logwarn } from './i18n';

const STORAGE_KEY = 'lp_settings';
const OWNER_KEY = 'lp_settings_owner';
const SYNC_DEBOUNCE_MS = 3000;
const SYNC_RETRY_MS = 30_000;

// Persist only explicit intent, not a speculative/default SettingsV2 snapshot.
// L2 keys are resolved against the actual base when applied.
type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
export type SettingsPatch = DeepPartial<Omit<SettingsV2, 'v' | 'ts'>>;
type PendingEdit = { at?: number; id: string; patch: SettingsPatch };
type Owner = string | null;
type Session = { owner: Owner; generation: number };
const pendingKey = (owner: string) => `lp_settings_pending:${owner}`;
let generation = 0;
let currentOwner: Owner | undefined;

// Both the side panel and dictionary iframe share extension-origin locks.
// Separate local and network locks so an offline edit never waits for HTTP.
const localChains = new Map<string, Promise<unknown>>();
function locked<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`lp-settings-${name}`, fn);
  }
  const task = (localChains.get(name) ?? Promise.resolve()).catch(() => {}).then(fn);
  localChains.set(name, task);
  return task;
}

async function readOwner(): Promise<Owner | undefined> {
  try {
    const stored = await chrome.storage.local.get('lpv_auth');
    const auth = stored.lpv_auth as { userId?: unknown; token?: unknown } | undefined;
    if (!auth) return null;
    return typeof auth.userId === 'string' && auth.userId && auth.token ? auth.userId : undefined;
  } catch {
    return undefined;
  }
}

async function captureSession(): Promise<Session | null> {
  const captured = generation;
  const owner = await readOwner();
  return owner === undefined || captured !== generation ? null : { owner, generation: captured };
}
function currentSession(session: Session): boolean { return session.generation === generation; }
async function ownsSession(session: Session): Promise<boolean> {
  return currentSession(session) && (await readOwner()) === session.owner && currentSession(session);
}

let current: SettingsV2 | null = null;
const listeners = new Set<(settings: SettingsV2) => void>();
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function subscribeSettings(listener: (settings: SettingsV2) => void): () => void {
  listeners.add(listener);
  if (current) listener(current);
  return () => { listeners.delete(listener); };
}

function publish(settings: SettingsV2, owner: Owner): void {
  currentOwner = owner;
  current = settings;
  for (const listener of listeners) listener(settings);
}

export function getSettingsSnapshot(): SettingsV2 | null {
  return current;
}

/** Get (creating with defaults when missing) the settings entry for an L2. */
export function ensureL2(settings: SettingsV2, l2Code: string): L2Settings {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  const key = settings.l2[l2Code] ? l2Code : settings.l2[base] ? base : l2Code;
  if (!settings.l2[key]) {
    settings.l2[key] = JSON.parse(JSON.stringify(L2_DEFAULTS)) as L2Settings;
  }
  return settings.l2[key]!;
}

export function l2SettingsFor(settings: SettingsV2, l2Code: string): L2Settings {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  return settings.l2[l2Code] ?? settings.l2[base] ?? L2_DEFAULTS;
}

async function readActiveL2(): Promise<string> {
  try {
    const stored = await chrome.storage.local.get('l2Language');
    return typeof stored.l2Language === 'string' && stored.l2Language ? stored.l2Language : 'en';
  } catch {
    return 'en';
  }
}

function normalized(blob: unknown): SettingsV2 | null {
  if (!blob || typeof blob !== 'object' || Array.isArray(blob)) return null;
  try { return normalizeSettingsV2(blob as SettingsV2); }
  catch { return null; }
}

async function readLocal(session: Session): Promise<SettingsV2> {
  const stored = await chrome.storage.local.get([STORAGE_KEY, OWNER_KEY]);
  const activeL2 = await readActiveL2();
  // Backward compatibility: an untagged old cache may paint locally once,
  // but never becomes eligible for upload. A known other owner never paints.
  const ownerMatches = stored[OWNER_KEY] === undefined || stored[OWNER_KEY] === session.owner;
  const base = ownerMatches
    ? normalized(stored[STORAGE_KEY]) ?? await migrateLegacySettings() ?? createSettingsV2(activeL2)
    : createSettingsV2(activeL2);
  // Restore a previously edited owner's pending choices even after switching
  // accounts and reopening offline; never adopt another owner's cache.
  const pending = session.owner ? await readPending(session.owner) : [];
  return pending.length ? applyEdits(base, pending) : base;
}

async function readPending(owner: string): Promise<PendingEdit[]> {
  const key = pendingKey(owner);
  const stored = await chrome.storage.local.get(key);
  const pending = stored[key];
  return Array.isArray(pending) ? pending.filter(
    (edit): edit is PendingEdit => !!edit && typeof edit.id === 'string' &&
      !!edit.patch && typeof edit.patch === 'object',
  ) : [];
}

// Only walk explicitly supplied keys. No cloned defaults/untouched siblings,
// including implicit L2 creation, can be mistaken for an intended write.
function mergeLeaves(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || ['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const base = target[key];
      const child = base && typeof base === 'object' && !Array.isArray(base)
        ? base as Record<string, unknown> : {};
      mergeLeaves(child, value as Record<string, unknown>);
      target[key] = child;
    } else {
      target[key] = value;
    }
  }
}

function applyEdits(base: SettingsV2, edits: PendingEdit[]): SettingsV2 {
  const next = normalizeSettingsV2(JSON.parse(JSON.stringify(base)) as SettingsV2);
  for (const { patch } of edits) {
    const { l2, ...global } = patch;
    mergeLeaves(next as unknown as Record<string, unknown>, global);
    for (const [code, edit] of Object.entries(l2 ?? {})) {
      if (!edit || ['__proto__', 'constructor', 'prototype'].includes(code)) continue;
      mergeLeaves(ensureL2(next, code) as unknown as Record<string, unknown>, edit);
    }
  }
  return normalizeSettingsV2(next);
}

/**
 * Fold the extension's pre-V2 flat keys into a `SettingsV2` blob.
 * Returns null when there is nothing to migrate.
 */
async function migrateLegacySettings(): Promise<SettingsV2 | null> {
  try {
    const stored = await chrome.storage.local.get([
      'theme', 'showTranslation', 'showGlossSaved', 'textSizePx', 'textScale', 'translationSize',
      'leading', 'typeFace', 'phoneticsMode', 'phoneticsScope', 'showPhonetics', 'showDefinition',
      'quizMode', 'byeonggi', 'useTraditional', 'extensionDisplaySettings', 'extensionPlaybackSettings',
      'extensionSpeechSettings', 'l2Language',
    ]);
    const display = (stored.extensionDisplaySettings ?? {}) as Record<string, unknown>;
    const playback = (stored.extensionPlaybackSettings ?? {}) as Record<string, unknown>;
    const speech = (stored.extensionSpeechSettings ?? {}) as Record<string, unknown>;
    const hasAny = Object.keys(stored).some((key) => stored[key] !== undefined);
    if (!hasAny) return null;

    const l2 = typeof stored.l2Language === 'string' && stored.l2Language ? stored.l2Language : 'en';
    const settings = createSettingsV2(l2);

    const theme = stored.theme ?? display.theme;
    if (theme === 'light' || theme === 'dark' || theme === 'system') settings.display.theme = theme;

    const typeFace = (stored.typeFace ?? display.typeFace) as SettingsV2['tokenizedText']['typeFace'];
    if (typeFace === 'default' || typeFace === 'serif' || typeFace === 'sans-serif') {
      settings.tokenizedText.typeFace = typeFace;
    }
    const textScale = typeof stored.textScale === 'number' ? stored.textScale : null;
    if (textScale !== null) {
      settings.tokenizedText.zoom = Math.max(0, Math.min(7, Math.round((textScale / 4) * 7)));
    }
    const translationSize = stored.translationSize ?? display.translationSize;
    if (typeof translationSize === 'number') settings.tokenizedText.translationSize = translationSize;
    const leading = stored.leading ?? display.leading;
    if (typeof leading === 'number') settings.tokenizedText.leading = leading;
    const quickGloss = stored.showGlossSaved ?? display.showGlossSaved;
    if (typeof quickGloss === 'boolean') settings.tokenizedText.quickGloss = quickGloss;
    const quizMode = stored.quizMode ?? display.quizMode;
    if (typeof quizMode === 'boolean') settings.tokenizedText.mode = quizMode ? 'quiz' : 'normal';

    const smoothScroll = playback.smoothScroll;
    if (typeof smoothScroll === 'boolean') settings.playback.smoothScroll = smoothScroll;
    const karaokeMode = playback.karaokeMode;
    if (typeof karaokeMode === 'boolean') settings.playback.karaokeMode = karaokeMode;

    const phoneticsMode = stored.phoneticsMode ?? display.phoneticsMode;
    const phoneticsShow = stored.showPhonetics;
    settings.l2[l2] = {
      ...L2_DEFAULTS,
      tokenSpan: {
        phonetics: {
          show: phoneticsMode === 'replace'
            ? 'word'
            : phoneticsMode === 'off' || phoneticsShow === false
              ? false
              : 'ruby',
          conditions: (stored.phoneticsScope ?? display.phoneticsScope) === 'hard' ? 'hardWords' : 'always',
        },
        definition: { show: (stored.showDefinition ?? display.showDefinition) === true },
      },
      display: {
        translation: (stored.showTranslation ?? display.showTranslation) !== false,
        traditional: (stored.useTraditional ?? display.useTraditional) === true,
        byeonggi: (stored.byeonggi ?? display.byeonggi) !== false,
      },
      speech: {
        voiceURI: typeof speech.voiceURI === 'string' && speech.voiceURI ? speech.voiceURI : null,
        rate: typeof speech.rate === 'number' ? speech.rate : 1.0,
      },
    };

    log('[LP Extension] settings: migrated legacy keys to SettingsV2', { l2 });
    return settings;
  } catch (err) {
    logwarn('[LP Extension] settings: legacy migration failed', err);
    return null;
  }
}

/** Write the flat keys the transcript/page readers consume (see module docs). */
function flatKeys(settings: SettingsV2, l2Code: string): Record<string, unknown> {
  const l2 = l2SettingsFor(settings, l2Code);
  const phoneticsShow = l2.tokenSpan.phonetics.show;
  const phoneticsMode = phoneticsShow === false ? 'off' : phoneticsShow === 'word' ? 'replace' : 'above';
  const zoom = Math.max(0, Math.min(7, settings.tokenizedText.zoom));
  const textSizePx = Math.round(16 + (zoom / 7) * 20);
  const textScale = Math.max(0, Math.min(4, Math.round((zoom / 7) * 4)));
  const displaySettings = {
    theme: settings.display.theme,
    showTranslation: l2.display.translation,
    showGlossSaved: settings.tokenizedText.quickGloss,
    typeFace: settings.tokenizedText.typeFace,
    textSize: textSizePx,
    translationSize: settings.tokenizedText.translationSize,
    leading: settings.tokenizedText.leading,
    phoneticsMode,
    phoneticsScope: l2.tokenSpan.phonetics.conditions === 'hardWords' ? 'hard' : 'all',
    showDefinition: l2.tokenSpan.definition.show,
    quizMode: settings.tokenizedText.mode === 'quiz',
    byeonggi: l2.display.byeonggi,
    useTraditional: l2.display.traditional,
  };
  return {
      theme: settings.display.theme,
      showTranslation: l2.display.translation,
      showGlossSaved: settings.tokenizedText.quickGloss,
      textSizePx,
      textScale,
      translationSize: settings.tokenizedText.translationSize,
      leading: settings.tokenizedText.leading,
      typeFace: settings.tokenizedText.typeFace,
      phoneticsMode,
      phoneticsScope: displaySettings.phoneticsScope,
      showPhonetics: phoneticsShow !== false,
      showDefinition: displaySettings.showDefinition,
      quizMode: displaySettings.quizMode,
      byeonggi: displaySettings.byeonggi,
      useTraditional: displaySettings.useTraditional,
      extensionDisplaySettings: displaySettings,
      extensionPlaybackSettings: {
        smoothScroll: settings.playback.smoothScroll,
        karaokeMode: settings.playback.karaokeMode,
      },
      extensionSpeechSettings: {
        voiceURI: l2.speech.voiceURI ?? '',
        rate: l2.speech.rate,
      },
  };
}

/** Account-tagged settings and flat mirrors commit together. */
async function persistLocal(
  session: Session, settings: SettingsV2, l2Code: string,
  pending?: PendingEdit[],
): Promise<boolean> {
  if (!await ownsSession(session)) return false;
  const values = {
    [STORAGE_KEY]: settings,
    [OWNER_KEY]: session.owner,
    ...flatKeys(settings, l2Code),
    ...(session.owner && pending ? { [pendingKey(session.owner)]: pending } : {}),
  };
  await chrome.storage.local.set(values);
  if (!await ownsSession(session)) return false;
  publish(settings, session.owner);
  return true;
}

function scheduleSync(owner: string, delay = SYNC_DEBOUNCE_MS): void {
  if (syncTimer) clearTimeout(syncTimer);
  const sessionGeneration = generation;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (generation === sessionGeneration) void syncAccount({ owner, generation: sessionGeneration });
  }, delay);
}

/** Load from local storage (a cached snapshot is never authorization to upload). */
export async function loadSettings(): Promise<SettingsV2> {
  const session = await captureSession();
  if (!session) return createSettingsV2(await readActiveL2());
  return loadForSession(session);
}

async function loadForSession(session: Session): Promise<SettingsV2> {
  return locked('local', async () => {
    if (!await ownsSession(session)) return createSettingsV2(await readActiveL2());
    try {
      const local = await readLocal(session);
      await persistLocal(session, local, await readActiveL2());
      return local;
    } catch (err) {
      logwarn('[LP Extension] settings: local load failed', err);
      return createSettingsV2(await readActiveL2());
    }
  });
}

/** Refresh the cloud base, fold only explicit pending edits into it, and
 * acknowledge just the successfully sent snapshot of the queue. */
async function syncAccount(session: Session): Promise<void> {
  const owner = session.owner;
  if (!owner) return;
  return locked('network', async () => {
    if (!await ownsSession(session)) return;
    try {
      const result = await fetchSettingsBlob(owner);
      if (!await ownsSession(session)) return;
      const remote = result.status === 'existing' ? normalized(result.blob) : null;
      if (result.status === 'unknown' || (result.status === 'existing' && !remote)) {
        // Never treat a failed/unknown/malformed read as a blank account.
        if ((await readPending(owner)).length && await ownsSession(session)) scheduleSync(owner, SYNC_RETRY_MS);
        return;
      }
      const work = await locked('local', async () => {
        if (!await ownsSession(session)) return null;
        const pending = await readPending(owner);
        const l2 = await readActiveL2();
        // Preserve local legacy display for an empty account until their first
        // explicit edit; neither empty nor existing hydration is a write.
        if (!pending.length) {
          if (remote) await persistLocal(session, remote, l2);
          return null;
        }
        const next = applyEdits(remote ?? createSettingsV2(), pending);
        // Stamp the reconciled *explicit* edit, not defaults or restoration.
        next.ts = new Date().toISOString();
        if (!await persistLocal(session, next, l2)) return null;
        const changes: SettingsChange[] = [];
        const sent: PendingEdit[] = [];
        // Upgrade pre-PATCH pending IDs once, before their first dispatch.
        if (pending.some(edit => !edit.at)) {
          for (const edit of pending) edit.at ??= settingsEditTime();
          await chrome.storage.local.set({ [pendingKey(owner)]: pending });
        }
        for (const edit of pending) {
          const batch = settingsChanges(edit.patch, undefined, edit.at, edit.id);
          if (changes.length + batch.length > 256) break;
          changes.push(...batch);
          sent.push(edit);
        }
        return { pending: sent, changes };
      });
      if (!work || !await ownsSession(session)) return;
      const actual = normalized(await patchSettingsFields(owner, work.changes,
        () => currentSession(session)));
      if (!await ownsSession(session)) return;
      log('[LP Extension] settings: PATCH pending edits', { ok: !!actual, count: work.changes.length });
      if (!actual) {
        scheduleSync(owner, SYNC_RETRY_MS);
        return;
      }
      // A user may have edited again while the network was in flight. Keep
      // only unacknowledged edits; reapply them to the just-written cloud base.
      const remaining = await locked('local', async () => {
        if (!await ownsSession(session)) return [];
        const sent = new Set(work.pending.map(e => e.id));
        const pending = (await readPending(owner)).filter(e => !sent.has(e.id));
        const next = applyEdits(actual, pending);
        await persistLocal(session, next, await readActiveL2(), pending);
        return pending;
      });
      if (remaining.length && await ownsSession(session)) scheduleSync(owner);
    } catch (err) {
      logwarn('[LP Extension] settings: reconciliation failed', err);
      if (await ownsSession(session)) {
        try { if ((await readPending(owner)).length) scheduleSync(owner, SYNC_RETRY_MS); }
        catch { /* storage unavailable; next open retries */ }
      }
    }
  });
}

export async function hydrateSettings(): Promise<SettingsV2> {
  const session = await captureSession();
  if (!session) return createSettingsV2(await readActiveL2());
  const local = await loadForSession(session);
  if (session.owner) await syncAccount(session);
  if (!await ownsSession(session)) return loadSettings();
  return currentOwner === session.owner && current ? current : local;
}

/** Record the actual edited leaves, even if their local value is unchanged:
 * a cached/default UI is not proof that the cloud already has that choice. */
export async function mutateSettings(
  patch: SettingsPatch, l2Code?: string,
): Promise<SettingsV2> {
  const session = await captureSession();
  if (!session) return createSettingsV2(await readActiveL2());
  return locked('local', async () => {
    if (!await ownsSession(session)) return createSettingsV2(await readActiveL2());
    try {
      const base = await readLocal(session);
      const edit = { id: crypto.randomUUID(), at: settingsEditTime(), patch };
      const next = applyEdits(base, [edit]);
      const pending = session.owner ? [...await readPending(session.owner), edit] : undefined;
      if (await persistLocal(session, next, l2Code ?? await readActiveL2(), pending) && session.owner) {
        scheduleSync(session.owner);
      }
      return next;
    } catch (err) {
      logwarn('[LP Extension] settings: local edit failed', err);
      return currentOwner === session.owner && current ? current : createSettingsV2();
    }
  });
}

/** Cross-context: adopt only a cache tagged with the active account. */
export function watchSettingsStorage(): () => void {
  const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
    if (area !== 'local') return;
    if (changes.lpv_auth) {
      const before = changes.lpv_auth.oldValue?.userId ?? null;
      const after = changes.lpv_auth.newValue?.userId ?? null;
      if (before !== after) {
        generation += 1;
        current = null;
        currentOwner = undefined;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = null;
        void hydrateSettings();
        return;
      }
    }
    if (!changes[STORAGE_KEY]?.newValue) return;
    // Re-read atomically stored marker + blob, rather than adopting a delayed
    // event from a prior user or treating a cache notification as an edit.
    void (async () => {
      const session = await captureSession();
      if (!session) return;
      const stored = await chrome.storage.local.get([STORAGE_KEY, OWNER_KEY]);
      if (stored[OWNER_KEY] !== session.owner || !await ownsSession(session)) return;
      const settings = normalized(stored[STORAGE_KEY]);
      if (settings) publish(settings, session.owner);
    })().catch(() => {});
  };
  chrome.storage.onChanged.addListener(onChanged);
  return () => chrome.storage.onChanged.removeListener(onChanged);
}

/** Hydrate once per extension context; subsequent callers get the newest
 * same-account cache, not the original boot promise's stale snapshot. */
let bootstrapped: Promise<SettingsV2> | null = null;
export function bootstrapSettings(): Promise<SettingsV2> {
  if (!bootstrapped) {
    watchSettingsStorage();
    bootstrapped = hydrateSettings();
    return bootstrapped;
  }
  return bootstrapped.then(async () => {
    const session = await captureSession();
    if (session && currentOwner === session.owner && current) return current;
    return hydrateSettings();
  });
}
