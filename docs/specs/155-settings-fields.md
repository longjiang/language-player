# SPEC-155 — Settings field sync

## Metadata

- **Spec ID**: SPEC-155
- **Created**: 2026-12-27
- **Status**: Production clock migration and compatible Flask backend deployed (2026-12-27); compatible client rollout and monitoring pending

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

## Production backend rollout (2026-12-27)

Owner approved the exact additive migration followed by the compatible Flask
revision. The production privileged and runtime connections were checked
against the same PostgreSQL catalog (17.6), and the normal
`public.user_settings` table was confirmed eligible for PostgreSQL's
metadata-only constant-default column addition. Executed only the committed
`settings_fields.sql` in one transaction with a 1-second lock-acquisition
timeout and short statement/idle timeouts. All 43,437 existing rows were
preserved, the physical relation file was unchanged, and exclusive-lock
work took 0.159 seconds. The runtime role sees `field_clocks jsonb NOT NULL
DEFAULT '{}'::jsonb` and already holds SELECT/INSERT/UPDATE privileges.
No migration of preferences, data recovery, or other schema change occurred.

Flask production advanced from `c5296494c8f290e4ab31adfc2ad4d0ef4ed749cf`
to `8738cabb04821ed2265fc019d13b554d9f430b4f` (the approved contextual AI
dictionary, settings field/legacy guard, and read-only library count commits).
The tracked checkout was clean, remote branch and VPS fast-forwarded to the
same exact hash, the documented dependency step succeeded, and the gunicorn
service was restarted via ARCH-029 §3. Root and dictionary lookup returned
HTTP 200 before and after, service active with no unexpected restart.
Unauthenticated GET, PATCH and legacy PUT settings, mobile sync push, and
library count requests returned their expected 401 without writing anything.
Nineteen exact-revision focused fixture tests passed, including destructive
reset guards, duplicate/conflict handling, both HTTP settings write paths,
contextual dictionary behavior, and authenticated count contract. The
production venv does not include pytest; no test tooling was installed and
no authenticated production write was performed. Therefore live client
round-trip/field conflict monitoring remains part of compatible client adoption.

Code rollback uses ARCH-029 §3.3 and prior backend revision `c529649`.
Keep the additive `field_clocks` column intact on rollback; dropping it
could lose newly recorded clocks once compatible clients write. Do not
restore or alter any owner's settings. Web, extension and public app
releases were not part of this backend rollout.
