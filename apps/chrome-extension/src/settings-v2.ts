/**
 * Extension settings in the shared `SettingsV2` schema (SPEC-135 EXT-30).
 *
 * The extension used to keep its own flat keys (`extensionDisplaySettings`,
 * `showPhonetics`, `textSizePx`, …) with no account sync. It now stores the same
 * `SettingsV2` blob web/mobile use, under the same `lp_settings` key, and syncs
 * it through `GET/PUT /user-settings` with ts-based last-write-wins.
 *
 * Two compatibility layers keep the rest of the extension unchanged:
 *  - **Legacy migration**: on first load the old flat keys are folded into a
 *    `SettingsV2` blob (once), so existing installs keep their preferences.
 *  - **Flat mirror**: every persist (local change or cloud hydrate) rewrites the
 *    flat keys the transcript/page readers consume, so they keep working and a
 *    cloud change lands on every surface through their storage listeners.
 */

import {
  createSettingsV2,
  normalizeSettingsV2,
  L2_DEFAULTS,
  type SettingsV2,
  type L2Settings,
} from '@langplayer/shared';
import { fetchSettingsBlob, putSettingsBlob } from './user-settings';
import { getAuthState } from './auth';
import { log, logwarn } from './i18n';

const STORAGE_KEY = 'lp_settings';
const SYNC_DEBOUNCE_MS = 3000;

let current: SettingsV2 | null = null;
const listeners = new Set<(settings: SettingsV2) => void>();
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function subscribeSettings(listener: (settings: SettingsV2) => void): () => void {
  listeners.add(listener);
  if (current) listener(current);
  return () => { listeners.delete(listener); };
}

function publish(settings: SettingsV2): void {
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

async function readLocal(): Promise<SettingsV2 | null> {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const blob = stored?.[STORAGE_KEY];
    if (!blob || typeof blob !== 'object') return null;
    return normalizeSettingsV2(blob as SettingsV2);
  } catch {
    return null;
  }
}

async function writeLocal(settings: SettingsV2): Promise<void> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: settings });
  } catch (err) {
    logwarn('[LP Extension] settings: local write failed', err);
  }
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
    settings.ts = new Date().toISOString();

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
async function mirrorFlatKeys(settings: SettingsV2, l2Code: string): Promise<void> {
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
  try {
    await chrome.storage.local.set({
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
    });
  } catch (err) {
    logwarn('[LP Extension] settings: flat mirror write failed', err);
  }
}

/** Persist locally + mirror + debounced cloud sync (last-write-wins). */
async function persist(settings: SettingsV2, l2Code: string, sync: boolean): Promise<void> {
  await writeLocal(settings);
  await mirrorFlatKeys(settings, l2Code);
  publish(settings);
  if (!sync) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void (async () => {
      const auth = await getAuthState();
      if (!auth) return;
      const ok = await putSettingsBlob(settings as unknown as Record<string, unknown>);
      log('[LP Extension] settings: PUT /user-settings', { ok, ts: settings.ts });
    })();
  }, SYNC_DEBOUNCE_MS);
}

/** Load local settings, migrating the legacy flat keys once if needed. */
export async function loadSettings(): Promise<SettingsV2> {
  if (current) return current;
  const local = await readLocal();
  if (local) {
    publish(local);
    await mirrorFlatKeys(local, await readActiveL2());
    return local;
  }
  const migrated = await migrateLegacySettings();
  const settings = migrated ?? createSettingsV2(await readActiveL2());
  await persist(settings, await readActiveL2(), false);
  return settings;
}

/**
 * Hydrate from the account row with ts-based LWW, then mirror so every surface
 * picks the (possibly remote) values up. Safe to call on every login/panel open.
 */
export async function hydrateSettings(): Promise<SettingsV2> {
  const local = await loadSettings();
  const blob = await fetchSettingsBlob();
  if (!blob) {
    await mirrorFlatKeys(local, await readActiveL2());
    return local;
  }
  const remote = normalizeSettingsV2(blob as unknown as SettingsV2);
  const localTs = Date.parse(local.ts) || 0;
  const remoteTs = Date.parse(remote.ts) || 0;
  if (remoteTs > localTs) {
    log('[LP Extension] settings: adopted account settings', { remoteTs, localTs });
    await persist(remote, await readActiveL2(), false);
    return remote;
  }
  // Publish to the account only when this install is strictly newer (e.g. the
  // first migration). Equal timestamps must not trigger a PUT on every page
  // load — two contexts bootstrapping would otherwise rewrite the row each time.
  if (localTs > 0 && localTs > remoteTs) {
    const auth = await getAuthState();
    if (auth) {
      const ok = await putSettingsBlob(local as unknown as Record<string, unknown>);
      log('[LP Extension] settings: pushed local settings to account', { ok, localTs, remoteTs });
    }
  }
  await mirrorFlatKeys(local, await readActiveL2());
  return local;
}

/** Mutate the settings blob (ts = now), persist, mirror and sync. */
export async function mutateSettings(
  mutate: (settings: SettingsV2) => void,
  l2Code?: string,
): Promise<SettingsV2> {
  const base = await loadSettings();
  const next = normalizeSettingsV2(JSON.parse(JSON.stringify(base)) as SettingsV2);
  mutate(next);
  next.ts = new Date().toISOString();
  const l2 = l2Code ?? await readActiveL2();
  await persist(next, l2, true);
  return next;
}

/** Cross-context: another extension page wrote the blob — adopt it. */
export function watchSettingsStorage(): () => void {
  const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
    if (area !== 'local' || !changes[STORAGE_KEY]?.newValue) return;
    try {
      publish(normalizeSettingsV2(changes[STORAGE_KEY].newValue as SettingsV2));
    } catch {
      // Ignore a malformed blob from an older build.
    }
  };
  chrome.storage.onChanged.addListener(onChanged);
  return () => chrome.storage.onChanged.removeListener(onChanged);
}

/** Hydrate once per extension context (settings module is a singleton). */
let bootstrapped: Promise<SettingsV2> | null = null;
export function bootstrapSettings(): Promise<SettingsV2> {
  if (!bootstrapped) {
    bootstrapped = (async () => {
      watchSettingsStorage();
      const settings = await hydrateSettings();
      // Re-hydrate after login/logout: the account row is per user.
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.lpv_auth) void hydrateSettings();
      });
      return settings;
    })();
  }
  return bootstrapped;
}
