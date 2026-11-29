# ADR-0057 — Saved task state is discarded only when the task itself changed

**Status:** Accepted (2026-11-29) — written after the incident it fixes
**Revision 1 (2026-11-29):** the first version of this rule did not exist, and adding lesson C's
➎–➐ wiped the unit.
**Revision 2 (2026-11-29):** the compatibility list stopped *additive* bumps from hurting, but a
structural change still discarded a whole book. Saved state is now **self-describing**: every save
stamps each blank's signature and a task digest, and the gate filters **per blank** instead of per
book. A changed question now costs that answer and the task's verdict — not the unit. Decision 6
is added and the rejected "fingerprint" alternative becomes what shipped.
**Revision 3 (2026-11-29):** the signature first included `accept[]`, which both apps rewrite for
zh at load time (`expandAcceptedVariants`) while the TOC digest is computed server-side from the
authored task. The two disagreed for **every** Chinese task, so every attempt saved since rev. 2
was reported as "content changed" and dropped from the roll-up — E ➊/➋ lost their ticks the day
the mechanism shipped. `accept` is out of the signature, signatures are versioned (`v2`), and an
old (`v1`) signature or digest is migrated rather than read as a change (decision 6 amended).
**See also:**
- [ADR-0044: Textbook exercise state](0044-textbook-exercise-state-local-only.md) — the content-version rule this corrects
- [SPEC-111: Task data sync](../specs/111-task-data-sync-and-recordings.md) — the server copy, which applies the same gate to its rows
- [SPEC-095: Interactive Textbook](../specs/095-interactive-textbook.md) — the content model whose version was bumped
- [ADR-0053: Task state syncs through Flask](0053-task-data-sync-and-user-files.md)

---

## Context

A task's saved answers are stamped with the book's `contentVersion`, and every reader of the
device copy — the task's store, the TOC's progress roll-up, the recall card, a carried blank —
loads state only when the stamp **equals** the book's current version (ADR-0044, SPEC-111). The
reason is sound: a re-authored task can leave a saved answer pointing at a blank that means
something else, or at no blank at all.

The gate is book-wide, though, and the version has to be bumped by hand. On 2026-11-29 the
additive change that added lesson C's ➎–➐ bumped `tblt-hsk4` from 4 to 5 — and the equality
check discarded **every saved answer and completion in unit 6 for every student**, including the
tasks whose blanks had not changed at all. The TOC came back empty apart from the newly
authored tasks, the server copy was ignored for the same reason, and nothing logged a word
about it. The bump was not even required by ADR-0044's own wording: "bump whenever authored
answers or blank ids change" — neither did.

So the rule was applied at the wrong granularity. Two things are wrong with an equality check
on a hand-maintained book-wide number:

1. **An additive change invalidates everything.** Adding a lesson or a task is the most common
   content change there is, and it makes no existing answer stale.
2. **The failure is silent and total.** This is the one gate that can throw away work a student
   did, and it throws away all of it at once, with no log line and no recovery in the UI.

## Decision

1. **Versions that only added tasks are declared compatible.** A new module,
   `packages/textbooks/src/content-version.ts`, holds
   `COMPATIBLE_CONTENT_VERSIONS: number[][]` — groups of versions whose saved state is
   interchangeable because no existing task's blank ids, kinds or answers changed between them.
   `isCompatibleContentVersion(saved, current)` is true for equal versions and for any pair in a
   group, false otherwise. `[[4, 5]]` is the first group: 5 added three tasks and touched
   nothing else.
2. **Every reader uses that function, not `===`**: the task store's constructor, both apps'
   `loadPersistedTask` (which the TOC, the recall card and carried slots read through), and
   `remoteStateForTask`, which filters `/tasks/state` rows. The server rows keep their true
   version — a row from a compatible version is adopted, not re-stamped.
3. **The book keeps version 5**, and the number is not reverted. Reverting would have discarded
   the work students had already done under 5 (the new tasks they had just completed) — a second
   wipe to repair the first. Being in a group is what makes 4 and 5 interchangeable; the number
   itself records that the corpus changed.
4. **The rules for the next change are written in the module**: adding tasks or lessons does
   **not** bump the version; changing a blank's id, kind or answer does, and the new version is
   **not** added to the old one's group; if a bump was made by mistake and users have already
   saved under it, add the pair to a group rather than reverting the number.
5. **A discard is logged.** Both `loadPersistedTask` implementations log the task id, the
   version it was saved under and the book's version when they discard state, and name the blanks
   whose answers were dropped. A loss of work must not be able to happen again without a line in
   the console.
6. **Saved state describes itself: per blank signatures are the primary gate.** Every save stamps
   `blankSignatures` (each blank's `kind`, `multiple` flag and `answer`) and a `contentDigest` over
   them ([content-signature.ts](../../packages/textbooks/src/content-signature.ts)). **`accept[]`
   is excluded**: it is expanded per L2 at load time, so including it made the client's digest
   differ from the server-computed one for every Chinese task (revision 3). Signatures and digests
   are versioned; a `v1` signature is compared on its first three fields and an unversioned digest
   is treated as "unknown" rather than as a change, so a format change cannot itself discard
   completions.
   On load, **each answer is kept only while its blank still means the same thing**; the task's
   attempt is kept only while the whole signature map matches, because a verdict is a snapshot of
   a grading run. The content version becomes the *fallback* for state that cannot describe
   itself, not the gate for state that can:

   | Saved state | The rule applied |
   |---|---|
   | Has signatures (every save from now on) | Per blank: a changed question loses its answer; unchanged answers and — when nothing moved — the attempt survive, whatever the book version says. |
   | No signatures (state written before this) | The content-version gate, exactly as revision 1: compatible versions load, others are discarded. |
   | Server rows | The content-version gate still applies: a row names a blank but carries no signature, so it cannot be verified per blank. Rows for blanks the task no longer has are dropped when the task is known. |

7. **The TOC gets a digest, not the answers.** `TocTree` deliberately ships no task bodies, so it
   cannot compare signatures. `TocTask.contentDigest` and `state.contentDigest` are compared
   instead, and `statesForProgress` drops an attempt whose digest no longer matches — the tick
   stops being true the moment a task's blanks move, without rewriting the student's answers.

## Where this rule is enforced

| Layer | What it does |
|---|---|
| `packages/textbooks/src/content-signature.ts` | `blankSignature` / `taskBlankSignatures` (what a saved answer is checked against), `adoptedTaskState` (per-blank filtering + the attempt rule), `taskContentDigest` and `stampedTaskState` (the migration stamp). **The primary gate.** |
| `packages/textbooks/src/store.ts` | Filters saved state per blank; keeps the attempt only when the signature map matches; stamps signatures and the digest on every save. Falls back to the version rule for legacy state. |
| both apps' `loadPersistedTask` | The per-blank gate for readers that have the book (`RecallCard`, a carried slot, the sync mirror), including the **progressive migration** that rewrites legacy state stamped and filtered; the version gate for readers without it. Logs dropped blanks and any discarded state. |
| `packages/textbooks/src/progress.ts` (`statesForProgress`) | Drops an attempt whose `contentDigest` no longer matches the task, so the TOC's tick is truthful even when nobody bumped the version. Never rewrites the answers. |
| `packages/textbooks/src/loaders.ts` | `TocTask.contentDigest`, so the progress roll-up can check a task without being sent its answers. |
| `packages/textbooks/src/content-version.ts` | `COMPATIBLE_CONTENT_VERSIONS` + `isCompatibleContentVersion`: the fallback for legacy state and for server rows. |
| `packages/textbooks/src/task-sync.ts` | `remoteStateForTask` keeps the version gate for rows (they carry no signature) and drops a row naming a blank the task no longer has. The rows themselves are never deleted, so they survive a bad bump. |
| `packages/textbooks/src/content-version.test.ts` | **A tripwire**: the book's pinned version must match an acknowledged constant. Bumping without recording the decision fails the suite, and the failure message states the three cases and points here. |
| `packages/textbooks/src/content-version.test.ts` | **A tripwire**: the book's pinned version must match an acknowledged constant. Bumping without recording the decision fails the suite, and the failure message states the three cases and points here. |
| `AGENTS.md` § *When You Make Changes* | The decision procedure, in the file every agent reads first. |
| SPEC-095 § *Content version and compatibility* | The same procedure for an author, next to the content model it governs. |

## If it happens again

Symptom: students report that a unit's answers or ticks have gone, usually right after a content
change. Since revision 2 the device copy keeps every unchanged answer, so a report now points at
one of two narrower things: **pre-signature state** (written before this record) or the **server
copy** of a changed task. Confirm before acting — open the app with `NEXT_PUBLIC_LOG_LEVEL=3` (or
`EXPO_PUBLIC_LOG_LEVEL=3`) and look for `Textbook: discarding legacy state for <task>` or
`Textbook: dropped changed blank answers for <task> - <blanks>`.

1. **Do not revert the book's version, and do not clear storage.** Reverting discards whatever was
   saved under the newer number — a second wipe to repair the first. Clearing storage is the one
   action that also destroys the device copy.
2. **Decide which case the bump was.** If no blank's id, kind or answer changed, it was additive
   and must not have bumped. If a blank did change, the discard is intended — but it should not
   have been book-wide, which is the granularity problem this record leaves open.
3. **Repair by declaring the pair compatible.** Add the two versions to one group in
   `COMPATIBLE_CONTENT_VERSIONS` and keep the current number. For an additive bump, that is the
   whole fix; for a structural bump, it trades precision for recovery and must say so in a
   revision of this record.
4. **Recover the data.** Signed in, the `/tasks/state` rows are still there — they were filtered,
   not deleted — and are adopted on the next load once the versions are compatible. Signed out,
   the device copy keeps every answer whose blank did not change; the log line names the blanks
   that were dropped, which are the ones the author changed.
5. **Prove it.** Reopen the TOC: the ticks return from the attempts, and a task's answers from its
   responses. Then update `ACKNOWLEDGED_CONTENT_VERSION` in the test only if the number itself
   changed.
6. **Record it.** Add the revision to this ADR with the date, the versions involved and whether
   any blank actually changed. A repeat is then a documentation failure, not a surprise.

## Alternatives rejected

| Alternative | Why not |
|---|---|
| Revert the book to version 4 | A second wipe: anyone who had already worked under 5 would lose that work, and the local state they hold is stamped 5. Reverting is only safe before a version has been live. |
| Accept any version (drop the gate) | The gate exists for a real hazard: a re-authored task would grade a saved answer against a blank that now means something else, and the student would see ticks and crosses they cannot account for. |
| Gate per **task** on a fingerprint, rather than per blank | Considered first, and it is what decision 6 derived from — but a task-level fingerprint still discards a whole task's answers when a single blank changes. The per-blank signature costs the same to implement (the fingerprint is per blank anyway) and loses strictly less, so it is what shipped. |
| Self-describing **server rows** (a signature column on `task_response`) | The right end state for cross-device precision, and the reason decision 6 is limited to the device copy. It needs a Supabase migration, a Flask payload change, a sync-entity contract change and a client-contract test — a cross-stack change to make a *copy* as precise as the working copy it copies. Recorded here rather than built. |
| Bump only on a structural change and never on an additive one, with no compatibility list | Correct going forward, but does nothing for state already saved under 5 — and the list is also what documents *why* two versions are interchangeable. |
| Remove the version check from the server row filter and let per-blank adoption decide | The filter is also what stops a row for a removed blank from being adopted into the store as a response nothing renders. |

## Consequences

- **A student keeps their answers across an additive content change.** The 4/5 group makes the
  state saved before lesson C's ➎–➐ load again on the next visit — locally where the device copy
  still exists, from the server where it does not.
- **The version is still the guard for a re-authored task.** A future structural bump that is
  not added to a group still discards state, exactly as ADR-0044 intends.
- **The list is a maintenance obligation.** It is a record of past compatibility, not a
  convention: a version added to a group wrongly (across a blank change) makes the guard
  permissive for that pair.
- **A wrong bump now leaves a trace.** The log line names the task and both versions, so the
  next occurrence is diagnosable from the console instead of from a student's report.
- **A structural bump no longer costs the device copy.** The changed question's answer and the
  task's verdict are dropped; every other answer in the book survives, and the book version is
  only consulted for state that predates signatures and for the server rows.
- **The version is still load-bearing, but for less.** It decides how a *server row* is read and
  how pre-signature state is read. That is why `AGENTS.md` still asks for the decision before a
  bump: the cost moved from "every saved answer" to "legacy state and the server copy", which is
  smaller but not nothing.
- **The TOC's ticks are now self-checking.** A task whose blanks changed shows no completion until
  it is redone, even if nobody remembered to bump the version — the digest, not a hand-maintained
  number, is what makes the tick true.
- **Server rows can lag a structural change.** A device that never held the device copy will not
  adopt old rows for a changed task (the version gate keeps them out); the answer is re-entered or
  recovered from the other device. Decision 6's table records this as the remaining coarse edge.
