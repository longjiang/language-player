# SPEC-155 — Settings field sync

## Metadata

- **Spec ID**: SPEC-155
- **Created**: 2026-12-27
- **Status**: Local development, rollout pending

Authenticated PATCH /user-settings and mobile settings upserts carry changes,
a bounded nonempty list of {path, value, at, id}. Paths are string arrays such
as ["l2","es","speech","readerVoiceId"] or ["review","dailyNewLimit"].
Null clears a nullable choice. Missing values and subtree replacement fail.
Exclude device-only offlineMode. Preserve unknown siblings and languages.
Return settings_v2 and ordered outcomes (applied, duplicate or conflict).
Log the complete merged snapshot in the same transaction. Preserve pending
account edits over hydration and pull, retry unchanged IDs until acknowledged.
Exercise stale disjoint edits, same-field replay, explicit clears, offline
reconnection and account changes with fixtures.

Roll out the clock column first, then both Flask paths, then clients. Never
fall back to uploading defaults. Keep legacy PUT and queued snapshots during
adoption. Merge supplied leaves only, guard stale and shrinking language
snapshots. Legacy intention cannot be inferred reliably even with those checks.
Monitor conflicts and legacy usage before separately approving retirement.
No deployment or personal data recovery is part of this change.
