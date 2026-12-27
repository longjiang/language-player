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

## Delivery and compatibility

Use the verified account subject as owner. Flask rejects a supplied mismatched
owner. Send 1–256 leaves, each with a stable ID and original UTC milliseconds.
Bounded paths follow the shared SettingsV2 sections and dynamic map keys.
Reject timestamps over five minutes in the future. Retry transient failures
with unchanged edits. A conflict acknowledges a superseded edit and returns
the winner. Explicit single-control choices can match a cached default.
Creating a language entry or mirroring a cache is never an edit.

Web persists individual batches under account-prefixed keys. Mobile stores
immutable operations in SQLite, separate from the authoritative cache.
The extension upgrades queued pre-PATCH IDs before sending. The prepared
backend migration is `settings_fields.sql`. Run it only during an approved
rollout. Guard a stale version, a shrinking full language map, or the paired
Quick Gloss and review-limit reset on legacy writes. A deliberate individual
reset remains allowed. Inspect `guarded` on legacy responses. Old clients
ignoring it can display a local change until their next refresh.

Keep sync pushes within Flask's 200-operation cap even after long offline
periods. Recheck the active account before dispatch and before applying
delayed responses. Never send a queued field operation under another owner.
