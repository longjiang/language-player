/**
 * Per-blank content signatures: the identity a saved answer is checked against (ADR-0057).
 *
 * The content-version gate is book-wide. That is fine for the *server* rows (which carry a
 * version and nothing else) but far too coarse for the device copy, which is the working copy
 * (SPEC-111): changing one blank's answer used to discard every answer in every task of the
 * book, and an additive change did the same until the version was declared compatible.
 *
 * A saved answer only needs to survive when the blank it answers still means the same thing.
 * That is what a signature captures — the blank's kind and its grading identity (`answer`,
 * `accept`, `multiple`) — so the store can keep the answers whose questions are unchanged and
 * drop only the ones whose question changed:
 *
 *   task changed a blank's answer  → that blank's answer is dropped, the rest survive
 *   task gained a blank            → all existing answers survive
 *   task dropped a blank           → that blank's answer is dropped, the rest survive
 *   task renamed a blank           → the old id's answer is dropped (it names nothing)
 *
 * Presentation-only fields (`expectedLength`, `prefill`, `audio`, a bank's option labels) are
 * deliberately not in the signature: they do not change what a stored value means.
 *
 * **The attempt (the tick and the result) is stricter.** It is a snapshot of a grading run, so
 * it is kept only when the task's blank *set* and every signature match exactly — a task that
 * gained a blank has not been completed in its current form.
 */
import type { AttemptRecord, PersistedTaskState } from './store';
import type { BlankSpec, Task } from './types';

/** Field separator: not a character that can appear in a kind or an answer. */
const FIELD = '\u0001';

/**
 * What a blank's saved answer must still line up with.
 *
 * `accept` is sorted so reordering it is not a content change. A `multiple` blank's answer is
 * a set, and the flag changes how it is compared, so it belongs in the signature.
 */
export function blankSignature(blank: BlankSpec): string {
  const accept = [...(blank.accept ?? [])].sort().join('|');
  return [blank.kind, blank.multiple ? 'multi' : 'single', blank.answer, accept].join(FIELD);
}

/** Every blank's signature, keyed by blank id — the unit a task's state is compared against. */
export function taskBlankSignatures(task: Task): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, blank] of Object.entries(task.blanks ?? {})) out[id] = blankSignature(blank);
  return out;
}

/**
 * A short digest of a task's signatures — for readers that do not have the task's blanks.
 *
 * The TOC is rendered from `TocTree`, which deliberately excludes task bodies so the client is
 * not sent every answer (`buildTocTree`). That leaves it unable to compare signatures, so the
 * tree carries this digest instead: it is enough to tell "this task's blanks are unchanged"
 * from "they moved", and it reveals no answer that the workbook does not print.
 */
export function taskContentDigest(task: Task): string {
  return digestOf(taskBlankSignatures(task));
}

/** FNV-1a, run twice with different offsets, so the result is 16 hex characters. */
function digestOf(signatures: Record<string, string>): string {
  const canonical = Object.keys(signatures)
    .sort()
    .map((id) => `${id}\u0002${signatures[id]}`)
    .join('\u0003');
  return fnv1a(canonical, 0x811c9dc5) + fnv1a(canonical, 0x01000193);
}

function fnv1a(text: string, offset: number): string {
  let hash = offset >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Whether a saved state's digest says the task's blanks are exactly as they are now. */
export function contentDigestMatches(task: Task, saved: PersistedTaskState): boolean {
  return Boolean(saved.contentDigest) && saved.contentDigest === taskContentDigest(task);
}

/** True when two signature maps describe the same blanks with the same grading identity. */
export function sameBlankSignatures(
  a: Record<string, string> | undefined,
  b: Record<string, string>,
): boolean {
  if (!a) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a[key] === b[key]);
}

/** The part of a saved task's state that can still be used, and what was left behind. */
export interface AdoptedTaskState {
  responses: Record<string, string>;
  updatedAt: Record<string, number>;
  /**
   * The saved attempt, when the task's blanks are unchanged.
   *
   * A task that gained, lost or re-answered a blank has not been completed in its current form,
   * so the verdict (and the tick that reads it) is dropped while the surviving answers stay.
   */
  attempt: AttemptRecord | null;
  /** Blanks whose saved answer was dropped because the question changed. */
  droppedBlankIds: string[];
  /**
   * Whether the saved state carried signatures at all.
   *
   * `false` is state written before this existed: there is no per-blank evidence, so the caller
   * falls back to the content-version gate and **stamps the signatures on its next save**.
   */
  hadSignatures: boolean;
}

/**
 * Keep the saved answers that still answer a current blank, and only those.
 *
 * This replaces the version equality check as the *primary* gate: a saved state that describes
 * itself is filtered per blank, whatever version wrote it. State that does not describe itself
 * (legacy) keeps every answer that still has a blank, keeps its attempt, and is left to the
 * version gate — then upgraded by the next save (or by any reader that has the book).
 */
export function adoptedTaskState(task: Task, saved: PersistedTaskState): AdoptedTaskState {
  const current = taskBlankSignatures(task);
  const savedSignatures = saved.blankSignatures;

  const responses: Record<string, string> = {};
  const updatedAt: Record<string, number> = {};
  const droppedBlankIds: string[] = [];

  for (const [blankId, value] of Object.entries(saved.responses ?? {})) {
    // The blank is gone (or was renamed): the entry names nothing, and keeping it would both
    // store dead weight and make the sync push an op for a blank no task has.
    if (!(blankId in current)) {
      droppedBlankIds.push(blankId);
      continue;
    }
    // A signature map exists and disagrees: this saved answer belongs to a different question.
    if (savedSignatures && savedSignatures[blankId] !== current[blankId]) {
      droppedBlankIds.push(blankId);
      continue;
    }
    responses[blankId] = value;
    const stamp = saved.updatedAt?.[blankId];
    if (stamp !== undefined) updatedAt[blankId] = stamp;
  }

  // A blank that exists now but has no saved answer is not "dropped" — it was simply never
  // answered. Only a saved answer with no matching question is.
  //
  // The attempt is stricter than the answers: it is a grading snapshot, so it survives only
  // when every blank still means the same thing. **Legacy state has no signatures to compare**,
  // so it keeps its attempt and the caller's content-version gate is the whole decision.
  const attempt = saved.attempt
    ? savedSignatures
      ? sameBlankSignatures(savedSignatures, current)
        ? saved.attempt
        : null
      : saved.attempt
    : null;

  return {
    responses,
    updatedAt,
    attempt,
    droppedBlankIds,
    hadSignatures: Boolean(savedSignatures),
  };
}

/**
 * The state to persist: answers filtered to the current task, stamped with its signatures.
 *
 * Used by the migration path that upgrades a legacy state as it is read, so a task does not
 * have to be edited before it becomes self-describing.
 */
export function stampedTaskState(task: Task, saved: PersistedTaskState): PersistedTaskState {
  const adopted = adoptedTaskState(task, saved);
  return {
    taskId: task.id,
    contentVersion: saved.contentVersion,
    responses: adopted.responses,
    attempt: adopted.attempt,
    updatedAt: adopted.updatedAt,
    blankSignatures: taskBlankSignatures(task),
    contentDigest: taskContentDigest(task),
  };
}
