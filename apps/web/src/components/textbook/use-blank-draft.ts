'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTextbookTask } from './task-provider';

/**
 * How long after the last keystroke a field writes to the store.
 *
 * A text field used to call `setValue` on every keystroke, and every write persists the task
 * to device storage and enqueues a sync op — a 100-character note meant 100 writes for one
 * answer. The store is written once the student pauses instead; the field itself is driven by
 * local state, so the text never lags behind the cursor.
 */
const COMMIT_DELAY_MS = 500;

export interface BlankDraftBindings {
  /** What the field shows — the local draft, not the last committed store value. */
  value: string;
  onChange: (value: string) => void;
  /** An IME started composing: nothing is written until it finishes. */
  onCompositionStart: () => void;
  onCompositionEnd: (value: string) => void;
  /** Leaving the field writes whatever is pending at once. */
  onBlur: () => void;
}

/**
 * A text field's local draft, committed to the task store on a pause.
 *
 * Two things this is for:
 *
 * 1. **Debounce.** Typing writes to the store once the student stops, not on every
 *    keystroke; the store is what persists and syncs, so this is what stops a note field
 *    from pushing a hundred times for one answer.
 * 2. **IME composition.** A Chinese/Japanese/Korean input method updates the field with
 *    pinyin or kana that is not the student's text yet. Those updates are shown but never
 *    written: `compositionend` is the first moment the intermediate string becomes the
 *    answer. Without this, pinyin fragments were saved (and synced) mid-word.
 *
 * A value that changes elsewhere — the server adopting a newer copy — replaces the draft only
 * when this field has nothing pending, so it cannot overwrite what the student is typing.
 */
export function useBlankDraft(blankId: string): BlankDraftBindings {
  const ctx = useTextbookTask()!;
  const { store } = ctx;

  const getValue = useCallback(() => store.getValue(blankId), [store, blankId]);
  const storeValue = useSyncExternalStore(store.subscribe, getValue, getValue);

  const [draft, setDraft] = useState(storeValue);
  const draftRef = useRef(storeValue);
  /** The store value this field last saw or wrote, so its own write is not adopted back. */
  const committedRef = useRef(storeValue);
  const composingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // A value changed elsewhere: the server's newer copy, or another surface. Adopt it unless
  // this field is mid-composition or holding something not yet written.
  useEffect(() => {
    if (storeValue === committedRef.current) return;
    committedRef.current = storeValue;
    if (pendingRef.current || composingRef.current) return;
    draftRef.current = storeValue;
    setDraft(storeValue);
  }, [storeValue]);

  const commit = useCallback(
    (value: string) => {
      clearTimer();
      pendingRef.current = false;
      committedRef.current = value;
      store.setValue(blankId, value);
    },
    [clearTimer, store, blankId],
  );

  const schedule = useCallback(
    (value: string) => {
      pendingRef.current = true;
      clearTimer();
      timerRef.current = setTimeout(() => commit(value), COMMIT_DELAY_MS);
    },
    [clearTimer, commit],
  );

  const onChange = useCallback(
    (value: string) => {
      draftRef.current = value;
      setDraft(value);
      pendingRef.current = true;
      // An IME is still composing; `value` may be pinyin the student has not chosen.
      if (composingRef.current) {
        clearTimer();
        return;
      }
      schedule(value);
    },
    [clearTimer, schedule],
  );

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
    clearTimer();
  }, [clearTimer]);

  const onCompositionEnd = useCallback(
    (value: string) => {
      composingRef.current = false;
      draftRef.current = value;
      setDraft(value);
      schedule(value);
    },
    [schedule],
  );

  const onBlur = useCallback(() => {
    if (pendingRef.current) commit(draftRef.current);
  }, [commit]);

  // Navigating away unmounts the field before its pause elapses; the answer must not go with
  // it. The store outlives the component, so this write still lands.
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (pendingRef.current) store.setValue(blankId, draftRef.current);
    },
    [store, blankId],
  );

  return { value: draft, onChange, onCompositionStart, onCompositionEnd, onBlur };
}
