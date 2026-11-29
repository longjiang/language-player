# ADR-0057 — Saved task state is discarded only when the task itself changed

**Status:** Accepted (2026-11-29) — written after the incident it fixes
**Revision 1 (2026-11-29):** the first version of this rule did not exist, and adding lesson C's
➎–➐ wiped the unit.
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
   version it was saved under and the book's version when they discard state. A silent
   whole-book wipe must not be able to happen again without a line in the console.

## Alternatives rejected

| Alternative | Why not |
|---|---|
| Revert the book to version 4 | A second wipe: anyone who had already worked under 5 would lose that work, and the local state they hold is stamped 5. Reverting is only safe before a version has been live. |
| Accept any version (drop the gate) | The gate exists for a real hazard: a re-authored task would grade a saved answer against a blank that now means something else, and the student would see ticks and crosses they cannot account for. |
| Gate per task on a fingerprint of its blank ids/kinds/answers | The most precise rule, and the natural successor. It needs a new field in `PersistedTaskState`, a migration for state that has none, and a matching rule for the server's rows (which carry only a version). Worth doing when the next structural re-authoring lands; the compatibility group fixes the observed failure with no schema change. |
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
- **The fingerprint rule is the acknowledged better design.** It is recorded above rather than
  built, because it needs a state-schema change and a server-side counterpart, and the
  compatibility list is what makes the current behaviour correct today.
