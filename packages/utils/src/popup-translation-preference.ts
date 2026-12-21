/** Device-local UI preference, separate from reader and account settings. */
export const POPUP_TRANSLATION_KEY = 'lp_popup_context_translation';

export function createPopupTranslationPreference(
  read: () => string | null | Promise<string | null>,
  write: (value: string) => void | Promise<void>,
) {
  let shown: boolean | undefined;
  let loading: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const publish = (value: boolean) => {
    if (shown === value) return;
    shown = value;
    for (const notify of listeners) notify();
  };
  return {
    getSnapshot: () => shown ?? false,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    load() {
      if (shown !== undefined) return Promise.resolve();
      return loading ??= Promise.resolve().then(read)
        .then(value => { if (shown === undefined) publish(value === 'on'); })
        .catch(() => { if (shown === undefined) publish(false); });
    },
    set(value: boolean) {
      publish(value);
      // Storage can be blocked; the in-memory choice still lasts this session.
      try {
        void Promise.resolve(write(value ? 'on' : 'off')).catch(() => {});
      } catch { /* Browser storage is unavailable. */ }
    },
  };
}
