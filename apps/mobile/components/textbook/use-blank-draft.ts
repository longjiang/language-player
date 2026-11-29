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

/**
 * A text field's local draft, committed to the task store on a pause.
 *
 * React Native has no `compositionstart`/`compositionend`: the platform IME owns composition
 * and normally hands JS the composed text, so there is no intermediate pinyin to hold back.
 * The debounce is still what keeps a note from writing (and syncing) on every character, and
 * `onBlur`/unmount write whatever is pending so no answer is lost by leaving the field.
 *
 * A value that changes elsewhere — the server adopting a newer copy — replaces the draft only
 * when this field has nothing pending, so it cannot overwrite what the student is typing.
 */
export function useBlankDraft(blankId: string): {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
} {
  const ctx = useTextbookTask()!;
  const { store } = ctx;

  const getValue = useCallback(() => store.getValue(blankId), [store, blankId]);
  const storeValue = useSyncExternalStore(store.subscribe, getValue, getValue);

  const [draft, setDraft] = useState(storeValue);
  const draftRef = useRef(storeValue);
  /** The store value this field last saw or wrote, so its own write is not adopted back. */
  const committedRef = useRef(storeValue);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // A value changed elsewhere: the server's newer copy, or another surface. Adopt it unless
  // this field is holding something not yet written.
  useEffect(() => {
    if (storeValue === committedRef.current) return;
    committedRef.current = storeValue;
    if (pendingRef.current) return;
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

  const onChange = useCallback(
    (value: string) => {
      draftRef.current = value;
      setDraft(value);
      pendingRef.current = true;
      clearTimer();
      timerRef.current = setTimeout(() => commit(value), COMMIT_DELAY_MS);
    },
    [clearTimer, commit],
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

  return { value: draft, onChange, onBlur };
}
