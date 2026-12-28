# SPEC-157 supplement — owner-authorized study-time reset

Status: implementation contract, not a production rollout. See [SPEC-157](157-study-time-intervals.md).
This explicitly amends the earlier prohibition on deleting raw history only for
a deliberate, confirmed owner-initiated reset of one canonical language.

## 1. Measured study time (V3)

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
  column defaults to 0 for compatibility; an owner-locking insert trigger
  checks the tombstone even if an older writer omits epoch. Do not deploy
  older Flask code after a reset-capable deployment: it cannot communicate
  the epoch needed to resume fresh study.
  Before schema/endpoint readiness, status and summary omit no required older
  fields and advertise false reset capability; existing collection still works.
  After migration, even if new reset requests are disabled, the epoch fence
  remains enforced for interval writes. Migration and reset enablement require
  separate explicit authorization.

### API

Authenticated GET /study-time/status and GET /study-time/summary append
`resetEpochs: Record<L2, number>` and
`resetCapabilities: { measured: boolean, legacy: boolean }`. Both are empty/
false while reset schema is absent. Both also return `lastResetMs` (0 when
none), strictly increasing for an account on successful distinct resets so
clients can invalidate all stale per-language summary caches, including
other languages affected by overlap reattribution. Request checkpoint optional integer
`epoch` (default 0). A mismatch returns an outcome with `index`, `sessionId`,
`status: 'invalid'`, `reason: 'reset_epoch'`, `retryable: false`, and `epoch`
containing the authoritative current generation; clients must not remap old
data. The checkpoint validator rejects negative/non-integer/unsafe epochs.

POST /study-time/reset body:
`{ l2, kind: 'measured', expectedEpoch, requestId }`.
Validate canonical L2, strict keys, request UUID, expected epoch, verified
identity and owner RLS. Reject unauthenticated, disabled, missing schema or
conflicting requests. Successful response:
`{ l2, kind: 'measured', epoch, resetAtMs, requestId }`.
Use this response only for the bound account and refresh summary. A retry must
reuse the exact same request ID and expected epoch.

## 2. Legacy Classic time

Classic Nuxt `store/progress.js:setTime` explicitly prefers its greater local
cumulative total over the server and sends a snapshot to PUT /progress; mobile
legacy sync also sends snapshots. There is no generation or delta in this
contract. A timestamp or ordinary field-level last-write-wins cannot tell a
fresh cumulative Classic snapshot from deleted historical time. Thus neither
reinitializing the value to zero nor allowing subsequent old client writes can
guarantee deletion. y Classic edit, not a guaranteed
cross-device erased history; stale old Classic clients may still resurrect
the previous cumulative total. Do not use the full progress-row DELETE or
level-change reset workflow.

Classic `LanguageProgress.vue` exposes Edit hours with `edit=true` on
`pages/_l1/_l2/profile.vue`. The direct Spanish profile URL is not generated
on the deployed static site (HTTP 404); use
`https://v2.languageplayer.io/login/?redirect=%2Fen%2Fes%2Fprofile` (verified
HTTP 200), substituting URL-encoded current L1/L2. Classic's login page uses
the Vue client router to redirect to the requested profile on signed-in
mount or after login; do not require a full-page navigation to the ungener-
ated profile route. No Classic code/schema/behavior is modified.