// SPEC-161. Pure policy engine: injectable storage and SDK for synthetic tests.
// Never pass route paths, account objects, or free-form strings to this adapter.
export type AnalyticsChoice = 'granted' | 'denied' | null;
export type AnalyticsSnapshot = {
  ready: boolean;
  available: boolean;
  choice: AnalyticsChoice;
  active: boolean;
  offline: boolean;
  pending: boolean;
  failed: boolean;
};

const SCREEN_NAMES = [
  'home', 'explore', 'watch', 'dashboard', 'channels', 'my-channels', 'channel',
  'search', 'tv-shows', 'live-tv', 'local-media', 'watch-history', 'playlists',
  'liked-videos', 'dictionary', 'grammar', 'ai-chat', 'study-time', 'saved-words',
  'level-test', 'review', 'word-list', 'tasks', 'learning-path', 'reader',
  'image-reader', 'epub', 'web-reader', 'profile', 'settings', 'docs', 'support',
  'go-pro', 'go-pro-success', 'go-pro-error',
] as const;
export type AnalyticsScreen = typeof SCREEN_NAMES[number];
const screens = new Set<string>(SCREEN_NAMES);

export function safeNativeScreen(segments: readonly string[]): AnalyticsScreen | null {
  // Expo Router useSegments() gives route templates rather than actual URLs.
  const [tabs, group, section] = segments;
  if (tabs === '(tabs)') {
    if (!['(media)', '(reading)', '(vocab)', '(me)'].includes(group ?? '')) return null;
    if (!section || section === 'index') {
      return group === '(media)' ? 'explore' : group === '(reading)' ? 'reader' : 'home';
    }
    if (section === 'word') return 'dictionary';
    if (screens.has(section)) return section as AnalyticsScreen;
    return null;
  }
  if (tabs === 'go-pro-success' || tabs === 'go-pro-error') return tabs;
  return null; // auth, registration, account removal, onboarding/debug: excluded
}

export interface AnalyticsAdapter {
  setCollection: (enabled: boolean) => Promise<void>;
  setConsent: (analyticsAllowed: boolean) => Promise<void>;
  resetData: () => Promise<void>;
  screen: (name: AnalyticsScreen) => Promise<void>;
}

export interface AnalyticsStorage {
  read: () => Promise<AnalyticsChoice>;
  write: (choice: Exclude<AnalyticsChoice, null>) => Promise<void>;
}

export function createProductAnalyticsController(options: {
  configured: boolean;
  storage: AnalyticsStorage;
  loadAdapter: () => Promise<AnalyticsAdapter>;
  warn?: () => void;
}) {
  let state: AnalyticsSnapshot = {
    available: options.configured, ready: !options.configured, choice: null,
    active: false, offline: false, pending: false, failed: false,
  };
  const subscribers = new Set<() => void>();
  let sdk: AnalyticsAdapter | null = null;
  let initializing: Promise<void> | null = null;
  let queue = Promise.resolve();
  let revision = 0;
  let choiceVersion = 0;
  let lastScreen: AnalyticsScreen | null = null;
  const publish = (patch: Partial<AnalyticsSnapshot>) => {
    state = { ...state, ...patch };
    subscribers.forEach(listener => listener());
  };
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(() => undefined, () => undefined);
    return next;
  }
  async function failClosed() {
    revision += 1;
    lastScreen = null;
    publish({ active: false, failed: true, pending: false });
    options.warn?.();
    if (sdk) {
      try { await sdk.setCollection(false); } catch { /* fail closed at JS layer */ }
      try { await sdk.setConsent(false); } catch { /* retry on next choice/init */ }
    }
  }
  async function applyPolicy() {
    if (!sdk) return;
    const current = revision;
    const grant = state.choice === 'granted' && !state.offline && !state.failed;
    if (!grant) {
      await sdk.setCollection(false);
      await sdk.setConsent(false);
      lastScreen = null;
      publish({ active: false });
      return;
    }
    await sdk.setConsent(true); // adapter always denies all ad consent
    if (current !== revision || state.offline || state.choice !== 'granted') return;
    await sdk.setCollection(true);
    if (current !== revision || state.offline || state.choice !== 'granted') {
      await sdk.setCollection(false);
      return;
    }
    publish({ active: true });
  }
  function initialize() {
    if (!options.configured) return Promise.resolve();
    if (initializing) return initializing;
    initializing = serialize(async () => {
      try {
        sdk = await options.loadAdapter();
        // Reconcile any persisted SDK setting with the independent device preference.
        await sdk.setCollection(false);
        const choice = await options.storage.read();
        publish({ choice, ready: true, available: true, failed: false });
        await applyPolicy();
      } catch {
        await failClosed();
        publish({ ready: true, available: !!sdk });
      }
    });
    return initializing;
  }
  async function setChoice(allowed: boolean) {
    await initialize();
    if (!state.available || !sdk) return false;
    revision += 1;
    const choice = allowed ? 'granted' : 'denied';
    const current = ++choiceVersion;
    lastScreen = null;
    // Immediate JS event gate; serialization prevents stale grants racing revocation.
    publish({ choice, active: false, pending: true, failed: false });
    return serialize(async () => {
      try {
        if (current !== choiceVersion) return false;
        if (!allowed) {
          await sdk!.setCollection(false);
          await sdk!.setConsent(false);
          await options.storage.write('denied');
          await sdk!.resetData();
        } else {
          await options.storage.write('granted');
          await applyPolicy();
        }
        if (current !== choiceVersion) return false;
        publish({ pending: false });
        return true;
      } catch {
        // Never report a success or keep collecting after a persistence/SDK error.
        await failClosed();
        if (!allowed) { try { await options.storage.write('denied'); } catch { /* explicit failure remains visible */ } }
        return false;
      }
    });
  }
  function setOfflineMode(offline: boolean) {
    if (state.offline === offline) return Promise.resolve();
    if (!options.configured) {
      publish({ offline });
      return Promise.resolve();
    }
    revision += 1;
    lastScreen = null;
    publish({ offline, active: false });
    if (!sdk) return Promise.resolve();
    return serialize(async () => {
      try {
        await applyPolicy();
      } catch {
        await failClosed();
      }
    });
  }
  function trackScreen(name: AnalyticsScreen | null) {
    if (!name || !screens.has(name) || !state.active || !sdk) {
      if (!name) lastScreen = null;
      return Promise.resolve();
    }
    const current = revision;
    return serialize(async () => {
      if (!state.active || current !== revision || !sdk || lastScreen === name) return;
      lastScreen = name;
      try { await sdk.screen(name); } catch { options.warn?.(); }
    });
  }
  return {
    initialize, setChoice, setOfflineMode, trackScreen,
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
  };
}
