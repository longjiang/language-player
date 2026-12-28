# SPEC-157 — Measured V3 Study Time

## Metadata

- **Spec ID**: SPEC-157
- **Feature**: Crash-safe, cross-device study intervals (web, mobile, extension)
- **Status**: implemented; collection and reset schema migrated, production Flask
  and internal TestFlight 3.36.1 (77) live; privacy notice published and
  collection/measured reset enabled for all compatible authenticated clients.
  Public feature-client releases remain separate.
- **Created**: 2026-12-27
- **ROADMAP Phase**: Cross-cutting learning progress and analytics
- **See also**: [SPEC-039 — Database migration](039-full-database-migration-supabase.md),
  [SPEC-053 — Offline mode and sync](053-mobile-offline-mode.md),
  [SPEC-041 — Account deletion](041-delete-account.md),
  [SPEC-128 — Level setup](128-onboarding-and-level-setup.md),
  [SPEC-129 — Learning Path](129-learning-path.md),
  [SPEC-146 — Dashboard widgets](146-dashboard-widgets.md),
  [ARCH-021 — Historical study activity analysis](../arch/021-language-study-activity-analysis.md),
  [ADR-0023 — Auth through Flask](../adr/0023-proxy-supabase-auth-through-flask.md),
  [ADR-0063 — Token acquisition](../adr/0063-one-token-acquisition-primitive.md)

## 1. Product decision and scope

Measure time actually spent learning each L2 in V3, including web, native
mobile (iOS and Android), and the Chrome extension. One account can use
multiple devices at once. Each instant of overlapping measured time must be
counted **only once for that person**, even when the activities have different
L2s or categories. Store original intervals from each device, not a running
total that clients can overwrite. Compute totals from the union of those
intervals; divide that union into disjoint attributed segments for breakdowns.

A 30-minute continuous video-study session is one logical interval, not 360
events at five-second cadence. Clients periodically update the same record,
checkpoint it locally for crash recovery, and batch its transmission. The
server does not run a timer after the client stops reporting. Data are an
estimate of supported in-app study activity, not proof of a person's attention
or a measure of language proficiency. Do not add engagement rewards, surveillance,
time limits, paid-feature gates or automatic level changes.

Keep V2 / Classic's cumulative legacy progress separate from V3's new interval
storage. No reconstruction of historic study sessions from cumulative totals,
watch history, content duration, review timestamps or sync logs; no changes
to the Classic frontend. Preserve its existing time, level and weekly-hours
contracts. A clearly labeled combined lifetime estimate can be displayed alongside
measured V3 time, not a fabricated daily or weekly history for Classic.

## 2. Documentation review and existing behavior

| Governing source | Verdict | Consequence |
| --- | --- | --- |
| Classic `layouts/default.vue`, `plugins/idle-vue.js`, `store/progress.js`; ARCH-001, Vuex stores | Consistent for legacy; obsolete as a V3 tracking model | Classic adds 1,000 ms per second for the selected L2 while `!isAppIdle`, with a five-minute inactivity threshold. It locally commits `zthProgress` at 15,000-ms multiples (the nearby comment about two minutes is stale), fetches server progress at 60,000-ms multiples, then pushes the higher local snapshot if needed. It restarts the timer when L2 changes. It has no trustworthy interval boundaries, cross-language overlap or device attribution. Keep the legacy contract; do not port the global layout timer. |
| SPEC-039, WS-2 Remaining User-Data Columns and WS-5.2; SPEC-053, conflict-policy table | Consistent if legacy and measured time stay separate | Existing Flask `GET/PUT /progress`, `DELETE /progress/<l2>`, sync entity and `public.user_progress(user_id,l2,time_ms,hours,level,weekly_hours,...)` continue serving legacy progress. Web/mobile `use-progress` hooks hydrate max cumulative time; existing level/goal writes can include stale copied time. Updated V3 level/goal clients must omit legacy time fields; new measured intervals never go through `/progress` or its existing sync entity. Preserve the older-client contract and do not retroactively rewrite old rows. |
| ARCH-021 §§1–2, 4, 6 | Consistent; explicitly identifies the gap | Prior watch-event analytics estimate content hours, not watch minutes. Legacy progress is cumulative, backfill timestamps are not session dates, and placeholder/capped hours exist; keep that historical analysis as-is. SPEC-157 supplies the prospective actual interval source rather than inferring sessions from position deltas or legacy sync logs. |
| ARCH-003; ADR-0023 (Decision); ADR-0063 (Decision); SPEC-155, Delivery and compatibility | Consistent | Use existing Flask auth, signed-in owner scoping, bounded payloads, stable retry identities, platform-owned token acquisition, durable account-safe queue. Do not share app tokens with extension pages or give clients direct DB access. |
| SPEC-010, video Watch; SPEC-150, continuous-reading speech/remote controls; SPEC-032/089/090/145, readers | Consistent; study tracking currently undocumented | Integrate with actual media and reader controllers, including paused-video active lookups and real audio playback. Do not change speech limits, media focus, reading position, or playback semantics. |
| SPEC-066 (SRS); SPEC-095 (interactive textbook); SPEC-115 (AI roleplay); SPEC-119/120 (grammar); SPEC-127 (level test) | Consistent | Observe user-initiated study interactions; never alter grading, curriculum, level-test scoring, conversation data or SRS intervals. |
| SPEC-075, webpage tokenization opt-in; SPEC-086 and ARCH-019, extension side panel/per-tab state, auth and data boundary | Consistent | Extension records study only when an elected LP transcript or interactive webpage context is active, not passive browser history, every site visit, or general streaming playback. No new host access or background tracking permissions. |
| SPEC-041, Data Flow; SPEC-060, Danger zone and Learning Progress | Consistent | New owner-scoped learning data participates in deletion cascade/cleanup; existing admin legacy time values require distinct labels, not silently repurposing them. |
| SPEC-128, Clear level; SPEC-129, D3 and Scope/non-goals | Consistent | Clearing a user's selected level preserves learning time and goals; FSI/range model is expected study investment, distinct from elapsed study time. No re-estimation of a user's level. |
| SPEC-146, catalogue and scope/non-goals; AGENTS.md docs-first and parity | Consistent with the approved additive widget amendment to SPEC-146 | Add measured analytics to both web and mobile, preserving widget packing/preferences/enablement. SPEC-157 defines the new widget data source and overrides the earlier deferred-new-data-source statement only for Study Time. No rollout, migration or public release implied by this spec. |

The V3 web `apps/web/src/hooks/use-progress.ts` and native
`apps/mobile/hooks/use-progress.ts` expose `setTime` but the current study
screens do not operate a comparable elapsed-study timer. The extension's
`progress-level.ts` and AccountModal use legacy progress for level preferences,
not interval collection. Existing Flask `routes/user_data_columns.py` delegates
to `utils_user_data.py` with row last-write-wins; moving V3 measured time into
that field would be lossy and would expose the new totals to legacy overwrites.
This specification is additive and introduces no conflicting legacy behavior.

## 3. What counts as study

All activities share a small, fixed taxonomy and a single logical active
tracker per signed-in owner per surface. The tracker consumes explicit
semantic events from the owning study component, not raw global user input.
Use the canonical selected L2 (never L1 or a guessed language); if no valid L2
is available, do not track. Record elapsed wall time, not media position or
content duration: two minutes watching at 2× speed still counts two minutes,
and seeking, preload, and buffering do not create elapsed time.

| Activity | Qualifying state/events | End or stop counting |
| --- | --- | --- |
| `video` | Actual playback in an elected LP video, local media or deliberately watched Live TV/extension transcript. **Paused video counts** during active subtitle study, word lookup, example inspection, AI explanation, or other explicit study interaction in that same context. A deliberate Pause may start/renew its short study lease. A muted but actively watched video may count. | Playback no longer progressing and no valid study lease; leaving the study context, panel closed, inactive tab/window, hidden unrelated playback, owner or L2 changes. Autoplay dashboard previews do not count without explicit watch intent. |
| `listening` | Natural Reading, lesson audio or deliberate standalone listening actually playing through the existing media/speech controller. Record passive time without requiring repeated taps; supported intentional background/lock-screen playback only while demonstrably continuing. | Pause, end, stall/interruption, settings preview, generated audio waiting, unsupported background/suspended state or ownership loss. Do not extrapolate an entire spoken sentence or queued page after a crash. An actively reading paused learner may transition to reading. |
| `reading` | Open visible interactive EPUB/PDF/image/note/web reader or elected extension tokenized page; enter, turn a page, scroll, select a word, study a translation or otherwise interact meaningfully. Includes time spent reading between such interactions within a bounded lease. | Inactivity lease expires, route closes, focus/background loss or language/owner changes. Thumbnails and shelf loading alone are not reading. |
| `review` | Review card shown after deliberate session entry, reveal/answer/rating, question interaction, active recall/SRS. Includes thinking time within the study lease. | Idle, dismiss review, route/focus/owner/L2 changes. Automated scheduling/sync and saved-word list preload are not review. |
| `lesson` | Actively studying a textbook/task, grammar point, explicit vocabulary/level exercise or test; task navigation, reading/answering, practice. | Inactivity or leave the activity. An answer being generated or automatic task load cannot renew it. |
| `conversation` | Active roleplay or learning AI conversation: learner sends a message, studies the answer, chooses a prompt, practices or interacts with the study conversation. Includes bounded reading/thinking time between direct actions. | Inactivity, leave conversation, owner/L2 changes. Background streaming, provider retries or token arrival never renew the lease. |
| `dictionary` | Deliberate standalone dictionary/word exploration outside another eligible study context, e.g. explicit searches/entry navigation. | Idle/close or return to another study context. Dictionary lookup while reading, watching or practicing is attributed to its parent context, not a second interval. |

Use a default **120-second inactivity lease** for reading, review, lesson,
conversation and standalone dictionary. For a paused video, use a **60-second
lease** after the last deliberate video-study interaction. The lease is a
bounded allowance for reading/thinking, not a claim of continuing attention.
Playback qualifies independently of the lease when actual progressing media
is observed. Initial deliberate entry into a visible study surface, including
resume from an approved foreground transition, seeds a lease; an unrelated
mouse move, hover, window focus alone, application render, background fetch,
subtitles advancing automatically or opening Settings does not. Reopening or
returning after idle requires new valid activity.

Count child study tools in the active parent (e.g. video paused during a
dictionary lookup or AI explanation; grammar dialogue in a lesson). Do not
create simultaneous nested intervals in one app. If a learner intentionally
switches into a different primary activity, close the old interval and open
the new one when eligible. Selecting a new item of the same type can remain
continuous when no inactivity or unsupported transition occurs; content
identifiers are local controller ownership only, never uploaded. Explicit
preview/pronunciation within another activity is part of that parent, not a
standalone listening interval. Dashboard browsing, settings, idle foreground
and passive unrelated media never qualify. Do not start a media or polling
task to artificially keep time running.

Web gates interactive study on document visibility and belonging to a live
study surface, with focus/lifecycle checks. Mobile gates on current navigation
focus/AppState, using real supported media-controller status rather than a
JavaScript timer in the background. Extension gates on the active watched
tab, LP study panel or enabled tokenization state, valid selected L2 and media
evidence. Close promptly on tab switch/removal, panel close, unsupported
navigation, extension disable or logout; the service worker must not infer
ongoing playback while the reporting context is suspended. An unobserved
background gap is not counted. Existing platform support for intentional
background audio (SPEC-150) governs what the recorder can verify; no new
native, browser or extension permissions in this change.

## 4. Session lifecycle, clock, and bounded durable checkpoints

- Beginning an eligible activity creates a random UUID (cryptographic randomness where available; identifier, not an authorization token) for
  the session interval and records its L2, primary activity, coarse source
  (`web`, `ios`, `android`, `extension`), selected proficiency level (integer 1–7, or null if unknown/cleared), and start UTC millisecond. The level is the learner’s selected profile level for this L2 at that time, not a content difficulty or inferred proficiency; never rewrite historical levels.
  Persist the current account and session first locally; only count while that
  account is known authenticated. Guest usage does not silently become a later
  account's study time. Offer sign-in where statistics are account-based.
- For a native study surface, resolve the current owner-scoped selected level
  from local storage before its first eligible entry; keep the asynchronous
  result bound to that focused screen and owner. If the snapshot is unavailable,
  record unknown. Delayed level hydration must not consume or cancel a deliberate
  study-entry lease. A level-only change splits the UUID at the observed
  boundary and may carry forward the remaining already-earned study lease,
  never extending its deadline or retroactively relabeling prior time. Other
  context changes, gaps and focus loss still end the lease.
- Every continuous qualified interval maintains a **confirmed** end, never an
  expected future end. Confirm time using elapsed monotonic ticks plus an UTC
  start anchor, observed state and lease expiration, not a timer callback count.
  While eligible, update the same durable local record at most every 10 s and
  promptly checkpoint/close on a known boundary or lifecycle signal. Missing
  ticks, system sleep or unsupported background do not prove playback/reading
  continued; cap to last supported observation and start a new interval when
  evidence resumes. On a live observed lease expiry, end at its deadline,
  not a later timer callback. Both starts and ends are half-open UTC timestamps
  `[start,end)`.
- Explicit pause without an applicable study lease, idle, focus/eligibility
  loss, known gap, activity/source/L2/selected-level change (including clearing) or account change closes the
  record at the last supported boundary. Never include the paused/ineligible
  gap in a longer interval. For a deliberately paused video with active study
  and no gap, continue updating its existing interval; when its study lease
  expires, close it. A later resumed activity opens a new interval. A single
  continuous interval is capped at four hours (roll seamlessly to a new UUID
  if still eligible) for bounded size and validation; ordinary 30-minute
  sessions remain one row.
- A process crash, forced close, browser reload or extension worker replacement
  recovers the persisted last confirmed end and finalizes the old UUID there,
  then opens a new UUID only when eligible again. The backend counts the
  explicit end on the last acknowledged checkpoint, plus any newer persisted
  checkpoint uploaded later. It never advances a server-side timer to now,
  fills gaps or presumes when the application actually crashed. A sudden
  crash can lose the unpersisted tail; this is conservative, especially on
  suspended or low-capability devices. Closing an interval does not increase
  its elapsed time.
- Use monotonic time for duration, UTC for comparison. A wall-clock jump or
  implausible monotonic delta ends at the last reliable checkpoint and starts
  a new UTC anchor once stable. Retain a trustworthy bounded server-time
  offset if available from ordinary authenticated traffic, not a new clock
  ping loop. Do not pretend cross-device clocks are perfectly aligned; offline
  skew can affect absolute ordering/attribution or apparent overlap. Never
  backdate or infer intervals from login, local counters or a later upload.
- Use existing account-scoped durable stores (web IndexedDB, native SQLite,
  extension durable extension storage), with one app-level tracker/library
  independent of rerendering. Web multi-tab/extension multi-context ownership
  must be explicit; stable sessions cannot share a UUID between autonomous
  writers. Multiple valid tabs/devices may produce overlapping intervals;
  deduplication is always server-side, even if local coordination failed.

### 4.1 Evidence for a deterministic overlap winner

To attribute overlapping intervals without multiplying duration, each interval
also contains a compact append-only list of UTC offsets/timestamps of
**qualifying direct study interaction** (no content or event payload). Capture
the first such interaction in each 15-second bucket relative to the start,
with deliberate eligible entry as the initial marker when applicable. Do not
make a database row per marker; append to the same compact interval checkpoint.
Use the actual observed marker time within the bucket, within the confirmed
interval, never a future tick or an automated player callback. This bounded
sampling means the winner is based on latest recorded qualifying interaction,
not an exact reconstruction of every physical interaction. Passive playback
does not renew direct evidence. A marker is recent for 120 s (60 s for video
study); its recency expires naturally. Open intervals retain markers only
through the confirmed end; roll at the duration cap so the marker list is
bounded (at most 960 markers per four-hour interval). Marker offsets are
immutable once acknowledged, and each later checkpoint is an append-only
extension. No individual input event, key, text, location, content ID, URL,
title or device fingerprint is recorded.

## 5. Dedicated data and protocol (not legacy progress rows)

Add an owner-scoped interval relation (working name
`public.user_study_intervals`) with a unique composite key
`(auth_user_id, session_id)`, UUID FK to `auth.users` with ON DELETE CASCADE,
immutable canonical `l2`, `activity`, `source`, nullable `level` (1–7), `started_at_ms`, a
monotonically increasing `confirmed_end_ms`, `checkpoint_revision`, closed
flag, bounded attention offsets, and server receive/update time. No caller
email, IP, content identifier or portable per-device fingerprint; distinct
random session UUIDs are sufficient. Index owner + overlapping time range
(start/end or indexed range); add DB enum/check constraints and restrict
direct client access/RLS as appropriate to the existing migration pattern.
A single primary-key row persists for an ordinary continuous interval.
Duration is derived from endpoints, not independently trustable client input.

**Production privilege preflight:** Supabase default ACLs can grant
`service_role` full access to new public tables, and a deployed Flask
connection may use the legacy privileged database URL. Because these are
private learner histories, explicitly revoke default grants from PUBLIC,
anon, authenticated, service_role and lp_backend on the two new relations;
grant lp_backend only SELECT, INSERT and needed mutable checkpoint/projection
columns, never DELETE/TRUNCATE or immutable identity updates under the initial
collection migration. The separately authorized owner-confirmed reset extension
(§12) adds narrowly scoped DELETE without granting TRUNCATE or changing identity
columns. No existing
role's global defaults or other relations are modified. Every study-time
database transaction must independently match the verified bearer subject to
both verified database claim representations, `SET LOCAL ROLE lp_backend`,
enable row security, and confirm RLS is active on both relations before any
query. Fail closed on mismatch; do not grant schema auth USAGE or use a
privileged connection fallback. Legacy progress is read-only in this path.
The migration remains separate from collection activation and frontend
publication; verify empty relations and unchanged legacy rows before any
local opt-in. A development-server pilot must additionally require an
explicit verified owner allowlist (single UUID), fail closed for every other
account, and keep the local activation timestamp and owner value in the
untracked local environment only. Do not synchronize these pilot variables
to production or enable public collection without a separately approved
release.
Flask is the sole gateway. Add signed-in private endpoints. A lightweight
`GET /study-time/status` handshake returns collectionStartMs and serverNowMs
only while the explicit activation flag is on; it has no write side effects.
Until enabled, refuse study-time transport rather than fall back to legacy.

The interval and summary endpoints are:

- `POST /study-time/intervals`: accept a bounded batch of interval snapshots
  (max 100 snapshots and 256 KiB serialized request, whichever comes first),
  each with stable sessionId, L2, activity, source, nullable selected `level` (1–7 or null), start/end milliseconds,
  revision, closed and attention offsets. No caller-controlled owner; derive
  from the verified JWT. An optional asserted owner can only narrow to that
  authenticated owner, never select a different one. Validate L2 against
  supported canonical codes; reject unknown enums, non-integer/unsafe
  milliseconds, zero/negative/reversed spans, spans over four hours, future
  end or start, timestamps predating the server's recorded V3 collection
  activation boundary, invalid UUID/revision, markers outside the span or
  multiple markers per bucket, oversized requests. A small positive wall
  skew can retry unchanged after time reaches the endpoint; do not
  automatically accept a future span, even with a server-side elapsed timer.
  Implausible clock data must be quarantined/reported locally rather than
  retrying forever. Allow old genuine offline intervals after activation;
  do not fabricate pre-activation rows or silently lose offline time.
- Upsert in an owner-scoped transaction with row locking. Stable session ID,
  immutable start/L2/activity/source/level and monotonic revision/end/marker-prefix
  make retries idempotent. Same exact revision/payload is duplicate;
  a stale revision with matching immutable fields acknowledges the current
  canonical revision, never rolls back. Same revision with conflicting
  payload, immutable identity mismatch, newer shorter end, non-prefix evidence,
  or reopening a finalized interval is invalid/conflict; do not overwrite.
  A later close of the same UUID can set closed without advancing time.
  Duplicate/stale acks carry canonical accepted revision/end/closed; applied,
  duplicate, stale, conflict, invalid (retryable clock vs terminal validation)
  outcome is per item. Report no private source text. A lost acknowledgement
  is not reason to create a new UUID. Never add durations on POST.
- `GET /study-time/summary`: return authoritative measured millisecond totals
  (overall, by L2, activity, selected level, and optionally source) as well as daily buckets for
  explicit bounded local dates and IANA time zone; max 366 days per range.
  Include all-time measured total and a separately labeled legacy estimate
  where applicable, along with server snapshot/as-of and collection start.
  An L2-filtered view is a projection of globally attributed data, never
  independently recomputing an L2-only union. Do not send a raw interval
  list to UI merely to sum it; no endpoint for an arbitrary supplied owner.
  Admin access, if needed on its existing per-user detail, is separately
  server-admin-checked and returns aggregates, not raw interaction timestamps.

Use the existing web session-token acquisition and native/extension auth
transport. Maintain a durable owner-scoped dirty/latest checkpoint outbox
reusing the same UUID/revision across retries; no whole-object legacy progress
writes or per-second network traffic. Coalesce unsent revisions for an
interval to its newest snapshot; a response acknowledging revision N cannot
erase a later local N+1 or alter another account. During live eligible use,
flush dirty snapshots periodically (initial target every 60 s), after
boundary/return online with a short debounce, on app lifecycle transitions
when safe, and on reconnect/restart, bounded batches with exponential
backoff/jitter. Never bypass explicit Offline Mode/network gates. Use a
single-flight drain and retry transient failures/401 refresh through existing
auth primitives. Queue remains durably pending on ambiguous transport errors;
invalid/conflicted entries are isolated and shown as unsynced, not silently
applied. Storage and payload sizes must be bounded; if an outbox limit is
reached, preserve unacknowledged data and clearly report that new collection
is paused, rather than overwriting or inventing time. Use an initially
generous cap (10,000 intervals or 32 MiB, whichever comes first) and measure
production/storage behavior before revising it. Acked finalized intervals can
be pruned from device queues; cached owner summaries are not writable time
sources.

Bind all checkpoint commits, dequeue, auth acquisition and delayed response
application to the captured account generation. On actual logout/account
change, stop tracking, checkpoint and best-effort flush under the old owner
when available, then respect existing logout/user-data wipe. Do not block
logout indefinitely for network, or use a new user's token for old records;
explain unsent time if it must be removed. On inconclusive refresh or temporary
offline, retain same-owner pending data rather than silently dropping it.
Account deletion must cascade DB intervals and derived rows, clear local
owner records and cancel upload; delayed old operations cannot resurrect data.

## 6. Server aggregation — union, then attribution

For a user and interval of interest, select **all potentially intersecting
raw V3 intervals, across all devices, languages, sources and categories**.
Clip them to the query boundaries. Treat endpoints as a half-open range;
zero-length touch/adjacency cannot be double counted. The authoritative V3
time is

```text
measured_ms = measure(union([start_i, confirmed_end_i)))
```

To partition the same union, sweep sorted interval starts/ends and attention
marker starts/expirations (plus query clipping). For each elementary segment
with one or more eligible raw intervals, assign its complete duration to
exactly one winner:

1. Prefer an interval with currently recent, qualifying direct study evidence
   to one without it (e.g. actively studying on mobile versus another device's
   passive video).
2. Among those with direct evidence, prefer the latest recorded qualifying
   marker **at that instant**, not a final last-interaction timestamp applied
   retroactively. Recency is bounded by §4.1.
3. For ties, or if all candidates are passive, prefer earliest active interval
   start (stable continuity); then lexicographic session UUID as a stable,
   platform-neutral tie-break. Do not prefer a device solely because it is
   web, mobile or extension. Never use network arrival order or server now.

Each winning segment has the winning interval's L2, activity, source and selected level. Merge
adjacent segments with identical attribution. No time is credited to a loser
for the same milliseconds, but raw overlapping records remain available for
recomputation. Attribution is a deterministic estimate at the recorded
sampling/clock resolution; total deduplication on the recorded time axis is
exact. Do not claim simultaneous actual attention across clocks could be
perfectly inferred.

Examples:

| Raw confirmed intervals | Measured/attributed result |
| --- | --- |
| A 14:00–14:20; B 14:10–14:30, both Spanish | 30 min Spanish, not 40. |
| A Spanish passive video 14:00–14:20; B Chinese direct review 14:10–14:15 | Overall 20 min, not 25. If B retains recent qualifying markers, 5 min Chinese review and 15 min Spanish video. |
| A Spanish direct interaction 14:10; B Japanese direct interaction 14:12, overlapping while recent | A retains overlap credit before B's later qualifying marker; B wins thereafter while recent (subject to later markers/lease). No time travels backwards to a later interaction. |
| A 08:00–08:12; same UUID replayed with older end 08:08 | One row; 12 min. |
| A 08:00–08:12; B 08:12–08:15 | 15 min total, no duplicated boundary. |
| Confirmed 14:00–14:15:30; crash then relaunch at 14:40 | 15 min 30 s, not 40 min; new record only after relaunch becomes eligible. |

Identical sum across language/activity/source/selected-level groupings must equal overall
measured milliseconds (and never exceed union); don't round each raw device
interval to seconds or sum rounded UI strings. Format aggregated durations
after aggregation. At millisecond precision every represented elapsed instant
counts at most once per account, including overlapping different languages.
User may have real time outside these supported contexts: do not infer it.

### 6.1 Efficient ranges, days and lifetime

Store UTC instants; convert requested local **calendar** day boundaries via
a validated IANA timezone. Interpret `from` inclusive, `to` exclusive;
never assume a day is 24 hours around DST. Use the supplied current reporting
zone (UTC fallback explicitly identified when no valid client zone), never
a coarse client offset or inferred IP location. Travel changes the display
slicing, not underlying records. Today and week start/end use the same zone;
default Monday week start with locale-appropriate formatting, independent of
the device's UTC midnight.

Keep initial implementation efficient with owner/range-indexed overlap
queries, sweep on endpoints/markers rather than enumerating seconds, and
bounded summaries. For sustained study history, maintain a derived,
rebuildable per-owner UTC-date projection: disjoint attributed segments for
that day and totals by L2/activity/source/selected level, plus optional rolled-up lifetime
totals. On new/extended interval or newly appended evidence, invalidate
every affected UTC day; recompute from **all** raw intersecting intervals
before publishing authoritative fresh results. The projection cannot be
`sum(old day totals + new device duration)`. Serialize or generation-check
concurrent dirty-day rebuilds so late/offline updates cannot overwrite a
newer union; a read after successful sync must see the current projection
or compute the dirty day directly, never claim stale numbers are current.
A local calendar day/range uses clipped disjoint segments near its edges
(sometimes spanning multiple UTC dates) and complete UTC-day totals in its
interior; lifetime is a sum of already disjoint day totals. Query work is
owner-scoped, indexed and bounded; no full-table scans or per-user N+1 scans
for admin dashboards. If implementation uses a simpler bounded on-demand
sweep before adding projections, benchmark realistic histories, prove its
limits and keep this derived-cache contract for scaling. Do not silently
truncate history or fake all-time time when a query is too expensive.

Raw V3 intervals are the authoritative record; derived caches are disposable
and reproducible. Preserve owner history across days, offline uploads and
device changes. Retain interval data only for the account's learning-history
purpose, with no third-party telemetry copy, and delete on account deletion.
Any later compaction/retention rule that removes original intervals must
preserve exact disjoint history and require a separate documented decision.
No automated raw history deletion in this feature. Test count and payload
growth with typical and adversarial long-lived sessions.

## 7. V2 compatibility and truthful statistics

- Leave Classic V2 row APIs, its cumulative per-L2 milliseconds and existing
  `zthProgress` storage alone. Ship no new Classic frontend. The new interval
  schema and endpoint are independent of `user_progress.time_ms`, `hours`
  and `user_sync_log` progress snapshots: old writes or deletions of progress
  can never create, overwrite or delete measured V3 intervals.
- In updated V3 web/mobile/extension, preserve legacy read compatibility for
  historical display, but when saving learning level or weekly goal omit
  copied `time`/`hours` fields and keep explicit level-clear semantics. Never
  write measured elapsed time into a legacy snapshot or mirror it back on
  `GET /progress`. Do not create legacy zero values or translate legacy time
  into a timestamped interval. Old installed clients remain compatible with
  their existing snapshot contract, not an inferred stronger guarantee.
- Existing legacy data remain an estimate. Read canonical resolved per-L2
  cumulative `time_ms` only when trustworthy enough to display; do not sum
  both `time_ms` and `hours` (they may overlap), fabricate time when missing,
  or treat the known placeholder/capped migration values in ARCH-021 as
  observed learning. Preserve raw rows; expose unreliable legacy values as
  unavailable/unknown rather than changing them. Where historical numeric L2
  mapping is ambiguous, keep unknown separate, never assign a guessed code.
- Today, week, day-chart, activity/source splits and streak-like metrics
  (if later added) are exclusively **measured V3** from the union. All-time
  measured remains separate. Optionally show `legacy estimate + measured
  V3` as a **combined lifetime estimate** only where a valid legacy value
  exists. The two systems can run contemporaneously and legacy lacks
  timestamps, so this combined display cannot itself be deduplicated across
  V2/V3; explicitly label it estimated and potentially overlapping. Do not
  claim unique measured lifetime across V2 and V3, use the combined value
  for ranking/achievements, or sum legacy estimates into dated or activity
  charts. Historical analytics (ARCH-021) retain their own definitions.

## 8. Approved presentation (web + mobile)

The recording/aggregation decisions above are independent of layout. Owner-approved
web + mobile parity: current-L2 Dashboard **Study Time** card (Today,
This week, Lifetime), larger readable labels and prominent duration values;
show only measured time on the dashboard, without version suffixes or a Classic line; tap/link to a detailed study-time view with daily bars
and activity breakdown. If a combined lifetime estimate is useful, show its
components and caveat as in §7. An all-language view must use the same global
partition; selected-L2 view is its projection. Detail chart's day label, week
period and dates use reporting timezone §6.1; minute/hour formatting and all
visible strings are localized, accessible and use semantic theme tokens. Use
text equivalents for chart data (not color-only) and predictable empty, error
and loading states. Signed out: sign-in prompt; signed in/no measured
intervals: zero measured time, not a legacy-only false history. Offline: show
last server-confirmed cached owner summary as such with pending-local-sync
indicator; do not simply add unacknowledged device durations to it because
they may overlap with other devices. Refresh after ack. No per-second server
requests or new chart dependency merely for a dashboard card.

Add a 2×1 Study Time widget to the existing SPEC-146 shared registry,
packing after Review in the catalogue without changing Continue Watching/Explore
priority, with its own localized customization toggle and default enabled for
signed-in learners. The title opens the current-language `/[l1]/[l2]/study-time`
detail on web and the matching native Study route. Keep the three headline
metrics in one row when space permits and wrap without shrinking below readable
labels on phones. Older configurations lacking the new key still work. The extension
records contribution independently and can link to the same account detail
view; no duplicate independent timer/statistics formula or second full
dashboard. Keep existing admin Learning Progress values marked as legacy;
any measured admin time shown gets a separately labeled aggregate from the
same calculation. No public or externally accessible reports.

### 8.1 Learning Path: effort versus plan

Show actual lifetime time recorded at each known selected-level snapshot on a separate line directly below the existing stop's estimated time investment.
Show “Time logged: {time}” only for a positive acknowledged duration for that
numeric stop, never for missing, zero or unknown level. Do not add top summary
cards, a second total estimate, or legacy time to Learning Path. Preserve the
existing estimated ranges, train-route stops, milestones, syllabus toggle and
current selected-level marker. Measured effort is not proficiency, completion,
or a guarantee of estimated time remaining; never promote automatically. Unknown
level and legacy totals remain available solely in Study Time detail. Cached
measurements retain their existing as-of/pending cues.

Detail uses a localized natural-order current-language title (e.g. “Spanish
Study Time”) with no middle dot or standalone measured-effort subtitle. An
accessible top-right ellipsis opens Refresh and, only when the authenticated
server reports reset readiness, Delete. Delete confirms permanent removal of
all measured time for the selected language only; see the separate
[reset contract](#12-owner-authorized-study-time-reset) for transactional and offline
safety. Show This week and
Lifetime selected-level groups side by side when their available width permits,
stacking on narrow screens. A separate bottom card, “Legacy Study Time from
Language Player 2”, contains only the large legacy duration and a short note
that Language Player V2 (Classic) time is an undated estimate separate from
measured time; hide the card when no legacy estimate exists. Do not repeat the
measured lifetime total there. The small Manage in Classic action directs the
learner to the existing Classic manual Learning Progress hours editor, explains
to close stale Classic sessions, set hours to zero, and refresh V3. There is no
new V2 delete endpoint or mutation; Classic cumulative sync cannot guarantee
old offline values will not return. All strings must be localized in all 18 locales.

### 8.2 Design diagrams (illustrative sample data)

![Example dashboard Study Time widget and detail view](assets/study-time-dashboard.svg)

![Example Learning Path effort versus plan](assets/study-time-learning-path.svg)

![Interval union and single overlap attribution](assets/study-time-overlap.svg)

These SVG diagrams illustrate information hierarchy and accounting, not live
user data, confirmed totals, app screenshots or new visual theme tokens.

## 9. Implementation sequence and verification gates

Implementation begins **after SPEC-156 feedback intake/admin tracking is
finished**, per owner instruction. Staged source-only changes, no application
of migrations, external/production data writes, deployment or store releases
without separate approval.

1. Prepare additive schema and backend validation/upsert, union-attribution
   sweep/summary and cache invalidation. Test synthetic intervals/fixtures,
   authorization, account deletion, immutable fields, retry and late upload
   before integration. Keep existing row progress tests passing.
2. Shared pure tracker state machine/time/attribution-contract types and
   transport queue adapters under existing per-platform boundaries; dispatch
   semantic events in each owning study context. No new third-party
   dependencies, browser permissions or iOS/Android background capability.
3. Integrate web, mobile and extension through matching acceptance criteria
   (including authorized extension playback and interactive page tracking);
   update V3 legacy progress writes to omit copied time fields. Tests use
   synthetic clocks/events, not real customer content or personal study history.
4. Implement approved learner presentation and required updates to
   `translations.csv`/18 locales, widget/governing docs and user-facing help.
   Review privacy notice to explicitly describe study-duration intervals,
   coarse source and aggregation (including LP-enabled extension only) and
   no collection of arbitrary browsing/content; obtain owner approval for
   any required public notice/retention changes before enabling production.
   Current policy already mentions interactions and timestamps, but do not
   assume it alone establishes notice or compliance for this new collection.
5. Verify and commit each coherent implementation item with docs-first
   workflow. Separate feature flag/compatible endpoint readiness and backend
   schema-first rollout from source implementation. On absent/unready
   endpoint keep collection disabled or pending under bounded limits; no
   fallback into legacy progress. Retain all new interval records on rollback,
   stop collection independently, and preserve V2 functionality. Any
   production activation, authenticated live smoke, deployment or extension/
   store release requires approval and deployment documentation.

### Acceptance criteria

- At least 30 minutes of continuous eligible video activity creates one
  interval with periodic checkpoints (not 360 rows); playback speed, seeks,
  duplicate network retries and dropped/out-of-order acknowledgements cannot
  inflate or shorten it. Paused-video subtitle/lookup study remains eligible
  until its lease expires; idle paused/lost focus counts no further time.
- Active reading, audio, SRS, textbook/grammar/test, conversation, standalone
  dictionary and enabled extension page/video study qualify with correct L2,
  category and coarse source. Nested dictionary is credited once to parent;
  dashboard previews, hidden irrelevant media, idle/unrelated browsing,
  buffering and settings do not keep a session alive. Verify platform-specific
  media controllers, explicit versus passive media and suspended background.
- Changing L2 or activity creates a new interval, not a gap-filling mutation.
  Kill/reload at a checkpoint; count only confirmed end, recover durable newer
  checkpoints offline and later re-upload under the same UUID; no indefinite
  server time. Test monotonic delta, clock jumps, idle beyond deadline,
  future/invalid timestamps, and duration rollover.
- Overlapping sessions within and across languages/devices (including
  triple overlap, enclosing intervals, tiny touching boundaries and late
  offline updates) sum to exact raw union; attribution based on recorded
  evidence changes only at correct boundaries. Grouped totals exactly
  add to all-language overall, independent of arrival order and query L2;
  display no duplicate rounded milliseconds. Test a day across DST and
  midnight in multiple zones, week boundaries and arbitrary reporting-zone
  changes; dates are local calendar boundaries, no daily legacy history.
- Selected level changes split intervals; historical snapshots and null values are immutable. Level 7 is valid; no retroactive level assignment, inference, or automatic promotion. Cross-device overlaps are attributed to the winning interval’s level, with level groups summing to measured time.
- An updated level/goal/clear-level action cannot overwrite legacy time and
  neither legacy progress writes nor ordinary account-progress sync can
  mutate V3 intervals. Unknown/missing/placeholder legacy estimates never
  masquerade as measured values.
- Auth/owner isolation, RLS/DB cascade, logout/account switches mid-retry,
  pending data, 401/token refresh, Offline Mode, storage/batch/rate limits,
  duplicate and immutable revision checks, and late dirty-day recomputation
  all have deterministic regression coverage. No text, URLs, IDs of learned
  content, precise interaction payload, private media or cross-site browsing
  data are submitted. An anonymous request sends none. Test deletion and
  delayed requests with synthetic identities only.
- Unit/fixture and integration checks across shared/web/mobile/extension
  and Flask, relevant old-progress regressions, all workspace typechecks,
  docs check and lint. Use documented Brave verification and existing
  compatible iPad 10 dev app/Metro without starting or rebuilding unrelated
  servers; exercise extension local build only with appropriate approval,
  report unavailable physical/real background behavior rather than claim it.
  No published release or live production writes are implied.

## 10. Open decisions

No remaining product-design blocker. The owner approved the recording model and
§8 learner presentation and asked for implementation after SPEC-156. Confirm
rollout and any required privacy-notice changes separately before activation.


## 11. Local implementation verification

- SPEC-156 finished locally before implementation. At this initial verification,
  SPEC-157 schema was prepared but **not applied**; Flask collection was disabled until explicit activation
  and a real collection-start timestamp. V2 rows are untouched.
- Backend synthetic fixtures (20 passing) exercise checkpoint identity,
  validation, selected-level immutability, overlap attribution (including
  unknown), DST, randomized union, projection, and owner authorization. Shared
  tests (10 passing) cover stable intervals, paused study lease, inactivity,
  media sampling, selected-level split, offline durable outbox, account-switch
  purge and explicit-disabled handshake. No real production data are used.
- Web/mobile learner views (82 focused UI tests), web textbook audio/word-bank
  (7 tests), extension suite (78 tests), and all seven workspace typechecks
  passed; changed extension entrypoints bundle in memory without bumping
  manifest or publishing. The unchanged transcript-dialog fixture has 12
  existing missing-SessionProvider failures reproduced with the original
  audio provider; separate from this change.
- Platform recording is conservative: foreground and actual media evidence,
  not a speculative timer while the device/browser is suspended. Intentional
  background playback not verifiable by the current JS client is not counted.
  Real-device pause/resume, extension supported sites, background behavior,
  production migration/RLS/account-deletion, and authenticated end-to-end
  checks remain to be verified before release. Public notice review and
  explicit deployment authorization are separate gates.

### 11.1 Real Brave and iPad 10 fixture verification (2026-12-28 UTC)

The owner requested local visual and recording verification on both surfaces.
The actual Study Time components, detail and Learning Path routes were
rendered in a real Brave session and the existing iPad (10th generation)
development binary. Separate temporary source stages, synthetic
authentication, isolated local checkpoint/cache storage and in-memory
fixture APIs using the real Python interval/sweep logic ensured no real
learner records or production database writes. The fixtures replace the
surrounding account/context and normal content feeds, not the measured
summary or recorder implementation.

- **Brave:** the actual widget/detail/effort views showed 25 minutes today
  and this week, 55 minutes measured lifetime, and the separate 2-hour
  Classic estimate. Seeded overlapping device rows were deduplicated; the
  displayed activity and selected-level groups summed to the measured
  period. The Learning Path retained the current-level marker and its
  independently estimated Spanish study plan. Actual browser interaction
  and IndexedDB checkpoints produced three distinct closed reading
  intervals at selected levels 3, 5 and unknown; the fixture API accepted
  all and the live summary increased by the accepted 30.731 seconds. A
  silent local video played and paused at 6 seconds; direct lookup renewed
  the study lease, the same UUID checkpointed at 53.012 seconds and closed
  at 68.877 seconds after inactivity without continuing to accumulate.
- **Physical iPad 10:** the actual dashboard widget displayed 15 minutes
  today, 40 measured this week/lifetime and separate Classic 18 hours.
  The detail chart showed Fri/Sat/Sun 5/20/15 minutes; activity groups
  Video 20, Reading 10, Review 5 and Dictionary 5 minutes; historical
  selected-level A2 10, B1 25 and Unknown 5 minutes. Learning Path displayed
  recorded 40 minutes and the existing 1000–3000-hour estimate separately,
  preserving the selected A2 route marker. The physical run revealed that
  asynchronous native level hydration could consume the initial reading
  lease. The governing spec was amended first and the fix verified with
  two distinct closed native intervals at levels 3 (13.878 seconds) and
  4 (11.594 seconds), continuing without a new interaction after the
  observed level-only change. A real native player decoded an original
  silent local test clip; its playhead reached 12.2 seconds and remained
  there after pause/lookup. The same level-7 video UUID checkpointed and
  finalized at 74.235 seconds after the finite paused-study lease; leaving
  the route did not change the confirmed duration. Unknown-level entry
  also produced a distinct closed 7.466-second row. The detail view
  refreshed to 41 measured minutes, showed C2 and Unknown, and preserved
  the 18-hour Classic estimate. The isolated fixture data and temporary
  services were cleared; Appium ended and the original Metro host restored.

All 11 focused shared tracker tests, 563 mobile tests (108 suites after
isolating two DOM-only fixtures from native service imports), seven workspace
typechecks and the docs check passed. Actual media pause/lease and route
lifecycle were verified on both surfaces; complete device crash/offline
recovery, suspended background playback, full real-account source-route
coverage, extension-site hardware, authenticated production API and real
PostgreSQL migration/RLS verification remain separate release checks. No
production study data or settings were altered, and no migration, deployment,
native build, or store release was performed.


### 11.2 Additive production schema and owner-scoped local pilot (2026-12-28 UTC)

The owner explicitly authorized migration `202612280002_user_study_time.sql`,
then a real-account pilot using only the local development Flask/web and
existing iPad 10 dev app. Read-only production preflight found both new
relations absent and the default PostgreSQL table ACL granting
`service_role` (BYPASSRLS) full privileges. The spec was amended first, and
migration commit `3c31350db` explicitly revoked those defaults on the two
new tables and granted only the required owner-scoped columns to lp_backend.
The exact migration (SHA-256
`7406546194923b93ef680d44d29e3e7653367a926277ec0aec04f9393f601425`)
passed a fresh disposable PostgreSQL rehearsal: private ACLs, owner-only
RLS, cross-owner denial, immutable identity columns, FK cascade and preserved
legacy progress. Local Flask role/claim confinement and the local-only
single-owner gate were implemented at `6d31f9c` and `5166dde`; all 25 scoped
backend tests passed.

The live database migration committed in a single transaction after asserting
both new relations empty, three RLS policies per relation, valid index,
cascading owner FKs, exact allowed column privileges, service/anonymous/
authenticated-role denial and active lp_backend RLS. The legacy
`public.user_progress` relation retained OID 3202298, 54,335 rows and 41,024
non-null time values; its full-row digest and time aggregate were unchanged
inside the transaction. A fresh post-commit read confirmed both new tables
existed and remained empty before collection. No legacy rows were converted
or backfilled.

A prospective local-only activation timestamp and the single verified
owner restriction were set in the untracked Mac development environment.
No owner identity or local pilot values are stored in the repository or
synchronized to production. The local Flask reloader restarted only the dev
child; anonymous readiness remained 401 and the public Flask route remained
404 (not deployed). Both local Brave and physical iPad signed-in account
views showed the measured baseline and separate Classic estimate. They
opened existing local/offline original-layout PDFs without page turns,
word saves, ratings or paid AI requests, intentionally overlapping reading
time. The actual authenticated local clients submitted real intervals; a
read-only restricted database query confirmed distinct web/iOS B2 reading
rows for the same owner, exact overlap subtraction, and equality between
the independently recomputed union and stored daily projection for total,
language, activity and level. Both Study Time interfaces refreshed to the
same measured total, while Classic remained unchanged. After a normal
dashboard reload more than 120 seconds after the stale web checkpoint, the
same interval finalized at the identical confirmed end and a higher
revision; no extra elapsed time was recorded. Both intervals were then
closed. No rows were manually fabricated or edited.

The existing iPad dev session and shared local servers were retained; the
disposable PostgreSQL rehearsal was stopped and the physical automation
session released. This is an explicitly authorized local owner-only pilot
on the migrated production data plane, not public collection. Production
Flask, web/mobile/extension releases, privacy-notice review and broader
real-account/suspended-background/extension-site verification remain
separate gates.

### 11.3 Owner-requested visual revision (2026-12-28 UTC)

Commit `5b4fb8b2c` simplifies the same measured-time presentation on web
and native without changing study accounting. Seven workspace typechecks,
nine focused web rendering regressions, web lint, three SVG XML validations
and the documentation check passed. All 18 translations were regenerated;
the CSV validator's 90 unrelated pre-existing errors were unchanged.

The real signed-in local Brave view showed three enlarged measured metric
values, no dashboard Classic estimate, natural-order localized detail title,
top-right ellipsis Refresh, two side-by-side level sections, and the
separate legacy-only estimate. The Learning Path had no top summary cards.
Its one positive recorded level displayed logged time directly after the
existing estimate; unrecorded levels and current marker were unchanged.
The existing physical iPad 10 dev app showed the same layout, including
the native menu and actual read-only refresh. Both level columns shared
one row, and the positive level displayed its logged time on a separate
line beneath the unchanged time-investment estimate. No real learner data
was changed, no activity was recorded, and Appium was released while
existing dev services and owner pilot were retained. An anonymous private
Brave check also confirmed that the Classic profile deep link hydrates the
real Classic app and prompts for login; the existing manual hours control
was checked from source, not used against the owner's account.


## 12. Owner-authorized study-time reset

Implementation contract, not a production rollout. This explicitly amends
the original prohibition on deleting raw history only for a deliberate,
confirmed owner-initiated reset of one canonical language.

### 12.1 Measured study time (V3)

- The separate destructive control confirms a permanent deletion of all measured
  V3 study time for the currently selected canonical L2, across devices. It
  preserves legacy Classic estimates, levels, goals, cards, history, and every
  other language's original interval records. All projections are rebuilt for
  affected days from surviving records, including reattribution of formerly
  overlapped time to other languages. No V2 or other user-data SQL mutation.
- A private owner-language reset tombstone contains a monotonically increasing
  epoch, server reset timestamp, and the most recent reset request UUID.
  Missing tombstone = epoch 0. It is retained even after all intervals disappear,
  and removed only with account deletion. No historical interval is retained to
  enforce this tombstone. No direct authenticated or anonymous table rights.
- Each newly created interval carries the epoch learned from the authenticated
  readiness handshake for its canonical L2. Omitted epoch means 0 for old
  clients. Each checkpoint of that UUID uses its original epoch; clients must
  never relabel an old checkpoint or buffered interval with a newer epoch.
  Stale/unknown epochs yield a terminal invalid outcome, regardless of
  wall-clock timestamp or ongoing/crossing activity. This blocks offline
  resurrection even if device clocks differ. After learning a newer epoch,
  abandon any old activity interval for that language and only record fresh
  activity with a fresh UUID and new epoch. Preserve other languages' outboxes.
- Every checkpoint batch, reset and summary uses the same owner advisory
  transaction lock. A reset physically removes raw rows for the selected owner
  and L2, recomputes affected UTC-day projections from all surviving languages,
  and advances the tombstone atomically. Projection empty rows can remain.
  Replays of the latest reset request UUID return the same epoch/time; stale
  expected epoch conflicts with HTTP 409 and must not be auto-retried as a new
  destructive request. A newer intentional reset needs a new explicit
  confirmation and request UUID.
- A separate additive migration grants owner-scoped DELETE on measured rows
  and private reset tombstone permissions, with RLS active. A raw row epoch
  column defaults to 0 for compatibility; an owner-locking INSERT/UPDATE trigger
  checks the tombstone even if an older writer omits epoch. On UPDATE it also
  requires transaction-local checkpoint epoch evidence and immutable raw epoch,
  preventing older writers from changing post-reset rows. Do not deploy
  older Flask code after a reset-capable deployment: it cannot communicate
  the epoch needed to resume fresh study.
  Before schema/endpoint readiness, status and summary omit no required older
  fields and advertise false reset capability; existing collection still works.
  After migration, even if new reset requests are disabled, the epoch fence
  remains enforced for interval writes. Migration and reset enablement require
  separate explicit authorization.

#### API

Authenticated GET /study-time/status and GET /study-time/summary append
`resetEpochs: Record<L2, number>` and
`resetCapabilities: { measured: boolean, legacy: boolean }`. Both are empty/
false while reset schema is absent. Both also return `lastResetMs` (0 when
none), strictly increasing for an account on successful distinct resets so
clients can invalidate all stale per-language summary caches, including
other languages affected by overlap reattribution. Request checkpoint optional integer
`epoch` (default 0). A mismatch returns an outcome with `index`, `sessionId`,
`status: 'invalid'`, `reason: 'reset_epoch'`, `retryable: false`, and `epoch`
containing the authoritative current generation plus `resetAtMs` (the
account-wide latest reset timestamp, 0 if no reset); clients must not remap old
data. The checkpoint validator rejects negative/non-integer/unsafe epochs.

POST /study-time/reset body:
`{ l2, kind: 'measured', expectedEpoch, requestId }`.
Validate canonical L2, strict keys, request UUID, expected epoch, verified
identity and owner RLS. Reject unauthenticated, disabled, missing schema or
conflicting requests. Successful response:
`{ l2, kind: 'measured', epoch, resetAtMs, requestId }`.
Use this response only for the bound account and refresh summary. A retry must
reuse the exact same request ID and expected epoch.

### 12.2 Legacy Classic time

Classic Nuxt `store/progress.js:setTime` explicitly prefers its greater local
cumulative total over the server and sends a snapshot to PUT /progress; mobile
legacy sync also sends snapshots. There is no generation or delta in this
contract. A timestamp or ordinary field-level last-write-wins cannot tell a
fresh cumulative Classic snapshot from deleted historical time. Thus neither
reinitializing the value to zero nor allowing subsequent old client writes can
guarantee deletion. The owner chose the existing manual hours editor instead
of a new V2 delete endpoint or permanent write suppression. Close any other
Classic sessions first, open the current-language Classic profile, choose Edit
hours, set hours to zero, save, and refresh V3. This is an ordinary Classic
edit, not a guaranteed cross-device erased history; stale Classic clients may still resurrect
the previous cumulative total. Do not use the full progress-row DELETE or
level-change reset workflow.

Classic `LanguageProgress.vue` exposes Edit hours with `edit=true` on
`pages/_l1/_l2/profile.vue`. The direct Spanish profile URL is not generated
on the deployed static site (HTTP 404); use
`https://v2.languageplayer.io/login/?redirect=%2Fen%2Fes%2Fprofile` (verified
HTTP 200), substituting URL-encoded current L1/L2. Classic's login page uses
the Vue client router to redirect to the requested profile on signed-in
mount or after login; do not require a full-page navigation to the ungenerated profile route. No Classic code/schema/behavior is modified.

### 12.3 Verification

Synthetic PostgreSQL rehearsal must prove the private ACL/RLS restrictions,
owner and selected-language scopes, account cascade, migration compatibility,
stale and crossing checkpoint rejection, repeat request idempotency and
conflicts, exact reattribution of overlapping remaining languages, and unchanged
legacy rows. Synthetic client fixtures cover cancellation, account switching
during requests, transport failure, stale outbox recovery, and known/unknown
capability states. No actual account reset, production migration, public deploy
or store release is authorized by this specification.

Backend commit `3379bc0` passed 29 scoped fixture tests. Migration and actual
disposable PostgreSQL rehearsal commit `d27b735ae` passed the ACL,
owner/language, epoch immutability, stale insert/update and crossing interval
fences, legacy-row preservation, cascade and exact cross-language overlap
reattribution tests. Migration 003 is prepared, **not applied to production**;
`STUDY_TIME_RESET_ENABLED` remains disabled. No learner data was reset.

Client commit `7ffc9132b` passed 32 focused regressions (shared 20, web
6, native confirmation hook 3, native auth transport 3), 78 extension tests,
all seven workspace typechecks and changed-web lint. Shared coordinator
fixtures exercise durable
owner/language epochs, offline stale/crossing checkpoint rejection, preservation
of other-language pending rows and fresh UUID creation after reset. Web
confirmation fixtures and the native confirmation hook fixtures exercise
explicit cancel (no request), conflict, identical retry intent, account/language
switching, stale-response rejection and authenticated transport. The existing
extension uses the same shared coordinator, with no independent reset UI.

The actual local Brave and iPad 10 owner pilot showed the Classic management
instructions and Manage in Classic link alongside the unchanged legacy
estimate. Local reset schema/enablement remains unavailable, so both real
ellipsis menus showed only Refresh. The previous measured totals and
Classic estimate stayed unchanged; no actual deletion or external
management link was invoked. Public Flask and public frontend/store
releases remain unchanged.


## 13. Production rollout and privacy notice (2026-12-28 UTC)

The owner authorized the latest Flask backend for TestFlight and subsequently
authorized migration 003 and measured reset capability. Production Flask
`543778058a0b66a5cc95e98e65cb3af1d5083646` was compared with its exact
predecessor `2a31dce71808c031ecd9865f73d07451141eeacd`: only SPEC-157
and SPEC-158 differed. All 80 scoped study, metadata and existing feedback
tests passed after isolating the synthetic fixture from local pilot flags.
The production backend was restarted, existing private routes denied anonymous
access, and the new metadata version and projection endpoints responded.

A fresh cutoff and explicit owner-only production gate were set without
copying the rest of the development environment. Under the restricted database
role, the owner's read-only summary succeeded and an unrelated owner was
denied. A post-activation iOS interval was observed, confirming real client
collection. Migration 003 (SHA-256
`e637abe9b0d66b76bcc64c2a7079faacc758ee55ccc98796b07629ef22385f1e`)
was applied in one guarded transaction: three raw rows, one day projection
and the legacy count/aggregate were unchanged; epoch zero was preserved, the
reset table empty, RLS and least-privilege grants/trigger verified.
Measured reset was then enabled for the restricted pilot, Classic reset
remained false. No learner reset was performed. Never roll back to a
pre-epoch interval writer after this migration; disable collection/reset
flags first if an incident requires containment.

The owner authorized general activation conditional on updating the privacy
notice. The published notice must describe the account-linked confirmed
study intervals, language, selected level, coarse activity/source and
interaction timing, purpose (private history and overlap deduplication),
limited extension scope, exclusions of content/URLs or unrelated browsing,
measured per-language deletion, minimal retained reset marker and separate
Classic estimates. The Markdown source, all 18 localized rendered policy
entries and regenerated native documentation are amended together. Publish
the policy-only web change from the exact live revision before removing the
production owner allowlist. Keep the existing prospective cutoff, no backfill,
and owner-scoped authorization/RLS. No other web, extension, Android or
public App Store changes are implied. The public notice describes the actual
data handling, not a guarantee of legal compliance; review any future new
purpose or disclosure separately and give users clear notice of significant
changes. The canonical web privacy notice is live; new native releases include the updated bundled text.


### 13.1 General activation completed

The main documentation commit `839275162` and policy-only isolated web
revision `98ae7ef6eb34ef4d176e259eb1313f1c50db0e3d` include the
same complete 18-locale notice. The staged source differed from the exact live
web revision only in the Markdown policy, 18 localized policy documents
and regenerated documentation. The production Next.js build, server and
edge bundling passed after restoring the installed nested dependency tree.
All 18 draft policy pages rendered the full disclosure, and landing, Explore,
support, login, auth providers and Flask proxy returned HTTP 200. The same
verified draft was promoted: Netlify deploy `6b31fa8dd5c625dbec541e07`,
prior deploy `6b31c787e8ef8a3a94598ce8`. All 18 official live policy
pages independently returned 200 and rendered the complete disclosure
before the owner allowlist was removed. Existing web features were not
released from master.

The owner allowlist alone was removed from the production environment; the
existing collection cutoff, enabled flags, least-privilege RLS and reset
epoch migration remain. Flask root returned 200, unauthenticated study
status/summary/reset and existing authenticated settings/support routes
returned 401, Gunicorn active with zero restarts. The read-only summary under
the restricted database role succeeded independently for the owner and a
verified test account, with no foreign rows visible; measured reset true
and Classic reset false. No production test reset or synthetic interval was
written. Compatible authenticated clients can now collect and perform an
explicit confirmed per-language reset. Public web study UI, extension and
store releases remain separate. On incident, disable collection and reset
or restore the owner restriction without removing migrated schema or
rolling back to an incompatible pre-epoch writer.
