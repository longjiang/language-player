/**
 * Which saved-state content versions a book may load (ADR-0057).
 *
 * ADR-0044 gates a task's saved answers on the book's `contentVersion`, so a re-authored
 * task cannot be graded against answers the student gave for a different exercise. The
 * gate is a string equality, which is correct for a task whose blanks changed — and wrong
 * for a change that only *added* tasks, because it also discards every other task's work.
 *
 * That is not hypothetical: adding lesson C's ➎–➐ bumped the book from 4 to 5, and the
 * bump wiped every saved answer and completion in unit 6 for every student. Versions listed
 * together below are **interchangeable** — no existing task's blanks or answers changed
 * between them — so state saved under either loads under either, on the device and from the
 * server.
 *
 * Rules for the next content change:
 *
 *  - **Adding tasks or lessons does not bump the version at all.** There is nothing stale to
 *    discard.
 *  - **Changing a blank's id, kind or answer does bump it**, and then the new version must
 *    NOT be listed with the old one: discarding the old state is the point.
 *  - If a bump was made by mistake and users have already saved under it, add the pair to a
 *    group (as 4/5 is here) rather than reverting the number, which would discard the work
 *    done under the newer one.
 */
export const COMPATIBLE_CONTENT_VERSIONS: readonly (readonly number[])[] = [
  // 5 added lesson C's ➎–➐ (the *Focus on Form* spread) and changed no existing task.
  [4, 5],
];

/**
 * Whether saved state stamped `saved` may be loaded by a book now at `current`.
 *
 * Equal versions always match. Otherwise the pair must be in a compatibility group above.
 * A version that is neither — an older app's content, or state saved before a task was
 * re-authored — is stale, and the caller discards it.
 */
export function isCompatibleContentVersion(saved: number, current: number): boolean {
  if (saved === current) return true;
  return COMPATIBLE_CONTENT_VERSIONS.some(
    (group) => group.includes(saved) && group.includes(current),
  );
}
