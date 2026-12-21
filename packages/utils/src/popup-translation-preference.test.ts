import { describe, expect, it, vi } from 'vitest';
import { createPopupTranslationPreference } from './popup-translation-preference';

describe('popup translation preference', () => {
  it('defaults off and restores both explicit choices in a fresh session', async () => {
    let disk: string | null = null;
    const open = () => createPopupTranslationPreference(() => disk, value => { disk = value; });
    const first = open();
    await first.load();
    expect(first.getSnapshot()).toBe(false);
    first.set(true);
    const reopened = open();
    await reopened.load();
    expect(reopened.getSnapshot()).toBe(true);
    reopened.set(false);
    const restarted = open();
    await restarted.load();
    expect(restarted.getSnapshot()).toBe(false);
    expect(disk).toBe('off');
  });

  it('notifies other open popups, and a late disk read cannot undo a tap', async () => {
    let restore!: (value: string) => void;
    const read = new Promise<string>(resolve => { restore = resolve; });
    const store = createPopupTranslationPreference(() => read, vi.fn());
    const notify = vi.fn();
    const unsubscribe = store.subscribe(notify);
    const ready = store.load();
    store.set(true);
    restore('off');
    await ready;
    expect(notify).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(true);
    unsubscribe();
  });

  it('keeps the current choice when storage is blocked', async () => {
    const blocked = () => { throw new Error('storage unavailable'); };
    const store = createPopupTranslationPreference(blocked, blocked);
    await store.load();
    expect(store.getSnapshot()).toBe(false);
    store.set(true);
    expect(store.getSnapshot()).toBe(true);
  });
});
