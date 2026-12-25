/** SPEC-153 source-bearing occurrence merge for the extension's optimistic
 * store and owner-scoped pending PUT queue. Server remains authoritative. */
import type { SavedLexicalItemRecord, SavedLexicalItemInstance, SavedLexicalItemStore } from '@langplayer/shared';
import { savedOccurrenceIdentity } from '@langplayer/shared';
import { pendingOpKey, type PendingSavedWordOp } from '@langplayer/utils';

function instances(word: SavedLexicalItemRecord): SavedLexicalItemInstance[] {
  if (word.instances?.length) return word.instances;
  return word.context ? [{ form: word.context.form, timestamp: word.date, context: word.context }] : [];
}
function instanceKey(instance: SavedLexicalItemInstance): string {
  const rich = savedOccurrenceIdentity(instance.form, instance.context);
  if (rich) return rich;
  // Do not collapse an opaque future source into an ordinary legacy snapshot.
  return JSON.stringify([instance.form, instance.context.text, instance.context.source ?? null]);
}
export function mergeExtensionSavedWord(old: SavedLexicalItemRecord | undefined, next: SavedLexicalItemRecord): SavedLexicalItemRecord {
  if (!old || old.id !== next.id) return next;
  const merged = new Map<string, SavedLexicalItemInstance>();
  for (const instance of [...instances(old), ...instances(next)]) {
    const key = instanceKey(instance);
    if (!merged.has(key)) merged.set(key, instance);
  }
  const all = [...merged.values()];
  return {
    ...next,
    date: Math.min(old.date, next.date),
    forms: [...new Set([...old.forms, ...next.forms])],
    entrySnapshot: old.entrySnapshot ?? next.entrySnapshot,
    context: all[0]?.context ?? old.context ?? next.context,
    instances: all,
  };
}
export function enqueueExtensionOp(queue: PendingSavedWordOp[], op: PendingSavedWordOp): PendingSavedWordOp[] {
  const previous = queue.find(q => pendingOpKey(q) === pendingOpKey(op));
  const newest = { ...op, updatedAt: Math.max(op.updatedAt, (previous?.updatedAt ?? 0) + 1) };
  if (previous?.type === 'put' && previous.word && op.type === 'put' && op.word) {
    newest.word = mergeExtensionSavedWord(previous.word, op.word);
  }
  return [...queue.filter(q => pendingOpKey(q) !== pendingOpKey(op)), newest];
}
export function overlayExtensionPending(store: SavedLexicalItemStore, queue: PendingSavedWordOp[], l2?: string): SavedLexicalItemStore {
  const result = { ...store };
  for (const op of queue) {
    if (l2 && l2 !== op.l2) continue;
    const current = result[op.l2] ?? [];
    const old = current.find(w => w.id === op.wordId);
    const list = current.filter(w => w.id !== op.wordId);
    if (op.type === 'put' && op.word) list.push(mergeExtensionSavedWord(old, op.word));
    result[op.l2] = list;
  }
  return result;
}
