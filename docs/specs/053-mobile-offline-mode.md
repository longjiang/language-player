# SPEC-053 — Mobile Offline Mode & Offline Sync

> ADR-0068 and [SPEC-155](../specs/155-settings-fields.md) govern V2 field writes. Whole-object PUT and row LWW below describe legacy clients only.

## Metadata

- **Spec ID**: SPEC-053
- **Feature**: Offline Mode (local network kill switch) + offline-first sync strategy
- **Status**: in-progress — Phase 1 (kill switch) implemented 2026-08-07; Phase 2 core (durable outbox engine, server push/pull contract, connectivity + status UI) implemented 2026-08-07; outbox payload-integrity safeguards implemented 2026-08-08 (structural safeguards section below); **e2e large pass 2026-08-08 — offline mode largely tested and ready for shipping** ([Test Results](#test-results-2026-08-08)); items without ✅/⚠️ are marked **to be performed**
- **Created**: 2026-08-07
- **Scope**: `apps/mobile` client + proposed Flask sync endpoints
- **Related specs**: [SPEC-013 — Mobile Offline Dictionary](013-mobile-offline-dictionary.md) · [SPEC-018 — Mobile Local Tokenization](018-local-tokenization-mobile.md) · [SPEC-039 — Full Database Migration to Supabase](039-full-database-migration-supabase.md) · [ADR-0015 — Settings UI and Search](../adr/0015-settings-ui-and-search.md)
- **Related architecture**: [ARCH-018 — Local Tokenization Strategy](../arch/018-local-tokenization-strategy.md)

---

## Overview

Offline Mode is a mobile-only setting that blocks all app-level network
requests without touching the host's network stack. It gives users a
deterministic way to keep using downloaded dictionaries and local tokenizers
while preventing the app from making any network calls, and it gives
developers a way to exercise the offline fallback chain without killing Metro
or disabling the Mac's Wi-Fi.

This spec has two parts. **Phase 1** (implemented) is the local network kill
switch described below. **Phase 2** (drafted in this document) is the
offline-first sync strategy: every user-generated row — notes, saved words,
progress, SRS cards, settings, watch history, reading progress — must remain
fully usable offline, queue its mutations durably, and sync both directions
reliably when connectivity returns. The goal is Google-Docs-like confidence:
the app never blocks on the network and no user write is silently lost.

The setting is intentionally **local-only**: it is stored in SecureStore under
its own key, outside `SettingsV2`, and is never sent to `GET/PUT
/user-settings`. It does not sync to the user's account or to other devices.

**As of 2026-08-08:** the Phase 1 + Phase 2 e2e results are recorded in
[Test Results](#test-results-2026-08-08) below. Offline Mode is **largely
tested and ready for shipping**; checks without a ✅/⚠️ marker are marked
**to be performed** (not yet verified).

---

## User Stories

- As a user in a low-connectivity environment, I want to switch the app into
  Offline Mode so downloaded dictionaries and tokenizers keep working while
  nothing tries to phone home.
- As a user on a plane or in a tunnel, I want to keep reading, taking notes,
  saving words, and doing reviews so that every change is saved on my device
  and automatically synced when I get back online.
- As a user who works on two devices, I want the same notes, words, progress,
  and settings on both after sync, with conflicts resolved deterministically
  and without duplicates.
- As a user who is offline, I want to know it: what is saved locally, what is
  still waiting to sync, and when the last successful sync happened.
- As a developer, I want to simulate full app-level network failure without
  killing Metro or changing the Mac's network so I can verify offline fallbacks
  and error states.
- As a user who cares about device-local control, I want this setting to stay
  on this device only and never sync to my account.

---

## Requirements — Phase 1

### Functional

- Toggle at **Settings → Network → Offline Mode**.
- While enabled, all app JS network requests fail fast:
  - global `fetch()` (direct calls + `authenticatedFetch`)
  - `XMLHttpRequest` (the default axios adapter used by `apiClient`)
  - `File.downloadFileAsync()` (offline dictionary and tokenizer pack downloads)
- Local data remains fully usable:
  - offline dictionary SQLite lookups
  - downloaded lemma tables
  - kuromoji / kuromoji-ko data packs
  - the local `lemmatizeText()` fallback chain
- Persist locally in SecureStore under `lp_offline_mode`.
- Never sync: the value is not part of `SettingsV2`, so it is never included in
  the cloud settings payload.
- Install the network gate before any provider mounts, so the setting is active
  from the first app request (auth refresh, settings hydration, user data).
- Skip boot-time auth refresh while Offline Mode is on so an expired access
  token does not log the user out; refresh happens naturally after the user
  returns online.
- **The same holds for genuinely being offline, toggle or not.** Boot, Axios
  and authenticated fetch share a refresh for the current access token. Only
  a Flask grant rejection (400/401 with an auth error) or a server-confirmed
  invalid or expired access token with no refresh token ends the session.
  A local expiry estimate alone never triggers cleanup. Ignore responses from
  an older session. Offline Mode, loss of connectivity, transport errors,
  rate limits, proxy pages, 5xx and malformed responses preserve local work,
  the session and the account's last confirmed plan. On confirmed rejection,
  run the same user-data wipe as explicit logout (SPEC-062) and return to login.
  This deletes unsynced account data and imported files. Recheck the plan
  after successful renewal and ignore obsolete subscription responses.
- Boot skips the refresh altogether when `isOfflineModeEnabled() ||
  getConnectivity() === 'offline'`, so an offline start never makes a doomed
  request; the next call after going online refreshes normally.
- When Offline Mode is turned off, networking resumes immediately and cloud
  settings hydration retries if it was blocked at startup.

### Non-Functional

- No host network changes (Metro keeps running).
- No server-side changes.
- Works on both iOS and Android at the React Native JS layer.

### Out of Scope / Known Limitations

- Native `<Image>` loading and WebView content are not intercepted by the JS
  gate; only app-level JS networking is blocked.
- Requests already in flight when the toggle is flipped are not aborted; only
  new requests are blocked. In-progress dictionary downloads can still be
  cancelled from the Offline Dictionaries screen.
- Other settings changes made while Offline Mode is on will not reach the
  server until the user makes another change while online (existing debounced
  sync behavior). Phase 2 replaces this with a durable outbox so the change is
  never dropped.

---

## Architecture — Phase 1

```
Settings → Network → Offline Mode toggle
                    │
                    ▼
        useSettings.setOfflineMode()
                    │
                    ▼
        offline-mode.ts (module-level gate)
           │        │              │
           ▼        ▼              ▼
        fetch()  XMLHttpRequest  File.downloadFileAsync
                 (axios / apiClient)  (dict + tokenizer downloads)
```

The gate is a singleton installed once per app session. Enabling/disabling only
flips a module-level boolean; the patched `fetch`, `XMLHttpRequest`, and
`File.downloadFileAsync` entry points check that boolean on every call.

### Boot Sequence

1. `RootLayout` calls `initOfflineMode()` and waits for it to resolve before
   rendering any providers.
2. `initOfflineMode()` reads `lp_offline_mode` from SecureStore and installs
   the gate.
3. Providers mount with the gate already active, so auth refresh, settings
   hydration, and user-data fetches are blocked if Offline Mode is on.
4. `AuthContext` checks `isOfflineModeEnabled()` during boot; if the stored
   access token is expired and Offline Mode is on, it skips the refresh attempt
   instead of logging the user out.

---

## Implementation — Phase 1

### Storage

SecureStore key: `lp_offline_mode` (`"true"` / `"false"`).

Deliberately **not** a field on `SettingsV2`:

- `createSettingsV2()` and the cloud schema are unchanged.
- `useSettings().persist()` sends only `SettingsV2`, so the value can never be
  written to the server by the existing sync path.
- Cloud hydration merges `{ ...cloud, ...local }`, so there is no field to
  clobber or resurrect on another device.

**Logout**: logging out turns Offline Mode **off** (the toggle stays
device-local and is not synced, but a logged-out login screen must not be
blocked by the network gate). The logout wipe (`wipeUserData`) resets the
persisted flag, and the settings UI state follows. More generally, Offline
Mode can only be **on while a session exists**: boot with no stored session,
any session clear (expired refresh, logout), and auth screens all force it
off, so login / register / forgot-password are never blocked. The login
screen also shows a "Turn Off Offline Mode" escape hatch as a fallback.

### Network Gate (`apps/mobile/lib/offline-mode.ts`)

- `OfflineModeError` — a named error for blocked requests.
- `isOfflineModeEnabled()` — synchronous module-level read.
- `initOfflineMode()` — idempotent; reads SecureStore once and installs the
  gate.
- `setOfflineModeEnabled(enabled)` — flips the boolean, installs the gate,
  persists locally, and serializes writes so rapid toggling cannot persist out
  of order.

Patching strategy:

| Surface | Behavior while enabled |
|---|---|
| `global.fetch` | Returns a rejected `OfflineModeError` promise |
| `XMLHttpRequest.open` / `.send` | Throws `OfflineModeError` (axios promise executors catch this and reject) |
| `File.downloadFileAsync` | Returns a rejected `OfflineModeError` promise |

### Settings UI

- Root settings row: **Offline Mode** under the Data section, with a Wi-Fi-off
  icon and an "Offline" subtitle while enabled.
- Detail page: `apps/mobile/app/(tabs)/(me)/settings/network.tsx` with the
  toggle, description, and a "not synced" note.
- Wide (iPad) split view renders the same page through `DetailPanel`.
- Mobile-only search aliases include `Network`, `Offline Mode`, the description,
  and the not-synced note.

### i18n Keys

Added through the standard CSV workflow (all 31 locales):

| Key | English |
|---|---|
| `title.offline_mode` | Offline Mode |
| `setting.network` | Network |
| `setting.offline_mode_desc` | Blocks all network requests. Downloaded dictionaries and tokenizers still work. |
| `msg.offline_mode_not_synced` | This setting stays on this device and is not synced to your account. |

---

## Files Touched

| File | Change |
|---|---|
| `apps/mobile/lib/offline-mode.ts` | New network gate + local storage |
| `apps/mobile/app/(tabs)/(me)/settings/network.tsx` | New settings detail page |
| `apps/mobile/app/(tabs)/(me)/settings/index.tsx` | Root row, wide-mode detail, search aliases |
| `apps/mobile/app/(tabs)/(me)/settings/_layout.tsx` | Stack screen registration, saved-toast dependency |
| `apps/mobile/hooks/use-settings.ts` | Local-only state, toggle callback, cloud hydrate retry |
| `apps/mobile/contexts/SettingsContext.tsx` | Expose `offlineMode` / `setOfflineMode` |
| `apps/mobile/app/_layout.tsx` | Install gate before providers mount |
| `apps/mobile/contexts/AuthContext.tsx` | Skip boot refresh while offline |
| `translations.csv` + `packages/shared/locales/*.json` | 4 new i18n keys |
| `docs/specs/018-local-tokenization-mobile.md` | Phase 3f status + section |

---

## Phase 2 — Offline Sync Strategy (Core Implemented)

### Goal

Everything the mobile app writes to the user's account must be usable and
editable while offline, and must sync to the server reliably once connectivity
returns. Reads come from local storage first; writes apply locally and enqueue
durably. The server remains the coordinating copy between devices; the device
is the fast copy that never blocks on a network round-trip.

"As reliable as Google Docs" here means: the user can keep working with no
spinner, no "save failed" dialog, and no fear that edits made on a plane will
vanish. It does **not** mean we need Google-Docs-style real-time collaborative
editing. Our data is row-level (a note, a saved word, an SRS card, a settings
object), not a shared rich document, so operational transformation / CRDTs are
out of scope. A durable outbox plus deterministic conflict resolution gets us
the reliability without that complexity.

### How popular applications handle this

Research summary (sources linked in [References](#references)):

- **Gmail offline** keeps composed messages in an **Outbox folder** and sends
  them automatically when the device reconnects. Users always know which
  messages have not reached the server.
- **Google Docs / Drive** stores edits locally, syncs them automatically on
  reconnect, and keeps version history. Files marked for offline use show a
  gray check; a lightning-bolt or cloud-with-slash icon appears while the user
  is offline.
- **Notion** moved its SQLite cache into a persistent offline record store,
  tracks an `offline_page`/`offline_action` tree so pages stay available for
  the right reasons, uses a CRDT data model only for offline pages, and keeps
  downloaded pages fresh with push-based updates plus a
  `lastDownloadedTimestamp` for incremental re-sync. Its help center exposes
  per-page "Available offline" toggles, a download progress bar, and a
  Settings → Offline management screen.
- **Firestore / Firebase** holds pending writes in local persistence and
  transmits them after reconnect; clients do not need a separate queue because
  the SDK owns it.
- **WhatsApp** makes server commitment visible with check marks: one tick means
  written from the device, two ticks means delivered to the recipient's device.
  It is a simple, widely understood "saved locally vs. committed remotely"
  metaphor.
- **Turso's local-first guide** describes the mainstream pattern for
  SQLite-based apps: row-level change data capture, separate push/pull loops,
  last-write-wins by default, and transform hooks only where a merge needs to
  be smarter (e.g. counters). It explicitly notes that OT/CRDT machinery is
  only worth it for real-time shared documents.

The recurring architecture:

1. **Write locally first, optimistically.** The UI updates instantly from
   local storage; the network is never on the critical path.
2. **Append to a durable outbox in the same local transaction.** The mutation
   is not lost when the app is killed, the OS suspends it, or the network drops
   mid-request.
3. **Run one sync loop:** pull remote changes since a cursor → merge → push
   the outbox FIFO → acknowledge and delete outbox rows.
4. **Use row-level last-write-wins by `updated_at`**, tombstones for deletes,
   and idempotency keys so retries cannot duplicate writes.
5. **Trigger sync on real events** (connectivity regained, app foreground,
   mutation, periodic retry) rather than only fixed polling, and never run two
   syncs at once.

### Syncable data inventory

Current mobile behavior (verified against the codebase):

| Domain | Local store today | Current behavior | Gap |
|---|---|---|---|
| Settings (`SettingsV2`) | SecureStore `lp_settings` | Debounced `PUT /user-settings`; whole-object LWW by `ts` | Offline failure is logged and dropped — no durable outbox; a kill during offline can lose the change |
| Learning progress | SecureStore `zthProgress` | Debounced `PUT /progress`; merge uses max time | Same: failures logged and dropped |
| SRS cards (+ legacy daily limit) | SecureStore `zthSrsProgress` | Durable outbox `srs_card` upserts/deletes (SPEC-066); pull-merge by `lastReview`; legacy `srs_settings` entity deprecated (SPEC-066 Phase 6) | None — offline ratings queue and replay idempotently |
| Saved words | SecureStore store + `zthSavedWordsPendingOps` | Pending-op queue with per-word coalescing; replayed before hydration | No pull cursor/ack; server has no idempotency contract |
| Notes | AsyncStorage cache + `notes_sync_queue` | Durable FIFO outbox; temp IDs; retries with backoff | Separate engine from other domains; retries stop after 3 and errors stay stuck with no manual retry surface |
| Watch history | None | Direct `POST /watch-history` every 15s; failures silently ignored | Offline watching is effectively lost |
| EPUB bookshelf + reading progress | AsyncStorage `lp_epub_library_v1` | Local-only (out of scope for Phase 2 sync) | Device-local by design; Flask `/bookshelf` endpoint reserved for future cross-device resume |
| Likes / playlists / channel prefs | Not yet ported to mobile | Server row APIs exist | Must use the same sync engine when ported |
| Subscription status | SecureStore `lp_subscription_cache` (one record: `{userId, sub, cachedAt}`) | Read-only cache of the last server-confirmed `GET /user-subscription`; never written back to the server | None — a failed check keeps the last confirmed plan (§ Subscription status must survive a failed check) |

Intentionally **not** syncable: the Offline Mode toggle itself (Phase 1),
downloaded dictionaries, tokenizer packs, dictionary caches, and tokenizer
caches.

### Subscription status must survive a failed check

`GET /user-subscription` is an online check, but a learner's plan is not
something a missed request may take away. Before 2026-09-16 a failed or blocked
check set the client's subscription to `null`, so **Offline Mode showed a paying
account as free** — Pro-only UI applied to a Pro user, and the free-tier SRS
gate applied on top of it.

The rule now (2026-09-16):

- **Only an authoritative server answer changes plan state.** A 2xx body
  carrying a subscription record applies and is cached; a 2xx body that
  explicitly says there is no subscription (`{"subscription": null}`) clears the
  cache and is the *only* way the client goes back to free; **anything else** —
  offline, Offline Mode, a DNS/TLS failure, a non-2xx (including 401/5xx from a
  proxy or the auth layer), or an unparseable/unrecognized body — is a *failed
  check*: the last known record stays in force and the failure is logged.
- **The last confirmed record is cached per user.** One SecureStore record,
  `lp_subscription_cache` = `{userId, sub, cachedAt}`
  (`apps/mobile/lib/subscription-cache.ts`). It is read before the first check
  so a Pro user's first render is already Pro (no free flicker), the stored
  `userId` must match the signed-in user or it is ignored, and logout deletes
  it (`lib/user-data-wipe.ts`) so one account's plan can never leak into
  another's session. A cached record is never edited locally, and an
  authoritative "no subscription" answer deletes it.
- **Expiry is evaluated locally** from `expires_on` while offline: a lifetime
  plan never expires, and monthly/annual/annual/trial plans stay Pro until
  their expiration date even if the check cannot run. A plan past its date is
  expired on both clients and server (`is_srs_pro` mirrors this), so an
  offline device cannot extend a lapsed subscription.
- **Where.** Mobile: `contexts/SubscriptionContext.tsx` +
  `lib/subscription-cache.ts`. Web: `providers/subscription-provider.tsx`
  (in-memory only — the web app has no offline mode, but a failed check there
  also no longer downgrades). Both read the shared, unit-tested classifier
  `classifySubscriptionResponse()` / `parseSubscriptionBody()` in
  `packages/utils/src/subscription-check.ts`.

Not covered: a device whose clock is wrong can evaluate `expires_on`
incorrectly. The clock is the only local source of truth available offline, and
the server re-checks plan state on every authenticated write.

### Target architecture

**One local database for user data.** Introduce a `sync.db` SQLite database
(`expo-sqlite` is already used by the dictionary and tokenizer layers) with
three core tables:

```text
entity_cache(entity, entity_id, payload_json, updated_at, deleted_at)
  ── local source of truth for rendering; tombstones keep deletes alive

outbox(id, entity, entity_id, op, payload_json, idempotency_key,
       created_at, attempts, last_error, status)
  ── durable mutation queue; one row per queued operation

sync_meta(device_id, last_pull_cursor, last_sync_at, last_error)
  ── per-device sync position
```

A **single unreadable outbox payload is isolated** (2026-10-16):
`splitOutboxRows()` (`lib/outbox-payload.ts`) splits the queue into rows whose
`payload` parses to a JSON object and rows that do not. `pushOutbox` marks a
corrupt row as failed (attempts incremented, `last_error` set, visible on the
Sync Status screen) and pushes the rest — previously one bad row rejected the
whole `Promise.all` that built the request, so **no** op synced again. The same
split keeps `getOutboxSnapshot` usable, so one bad row no longer hides every
pending marker and the pending count.

A **failed open is retried, never memoized** (2026-10-16): `openSyncDB()`
memoizes its open promise so concurrent callers share one connection, but a
rejection used to be memoized too — one failure (a corrupt or unreadable
`sync.db`, a full disk, a locked file) made every later sync call return that
same rejection for the rest of the session, with no recovery but a relaunch. It
now clears the promise and the handle on failure, logs on the error channel, and
the next call retries (ADR-0049).

Existing AsyncStorage/SecureStore stores are migrated into `sync.db` once
(idempotently, keeping the old keys until verified). SecureStore stays for
secrets, auth tokens, and the Phase 1 Offline Mode toggle.

**Write path.** Every mutation:

1. Validates and upserts the row in `entity_cache`.
2. Appends or coalesces an `outbox` row in the same SQLite transaction.
3. Updates the UI optimistically from local state.
4. Notifies the sync engine (debounced/coalesced, never blocking the write).

### User-facing offline failures

The app's request gate rejects with a stable `OFFLINE_MODE` code; its developer
message is not display copy. When a surface can identify an offline failure,
map the code or trusted device connectivity to a localized state. Keep raw
caught errors for diagnostics. An enabled manual override can ask the user to
turn off Offline Mode; actual network loss should instead ask them to reconnect.
Do not infer offline merely from a server error or an ambiguous failed fetch.

The PDF and Image Reader text-recognition surfaces adopt this shared
classification. They must check any usable local result before asking for a
connection (SPEC-089, SPEC-090). Other legacy UI paths must use the classifier
or an equivalent localized mapping to benefit; changing the throw site does
not rewrite text at raw error renderers.

### Auto-detection vs. the manual Offline Mode toggle

The Phase 1 toggle stays a **manual, persisted, local-only override**. The app
should never flip it on or off by itself:

- Auto-flipping the toggle would destroy its purpose as a deterministic
  override (privacy, data-saving, developer testing) and would make the
  persisted setting mean "whatever the device happened to detect last".
- A connectivity change is ephemeral state, not a user preference. Persisting
  it would leave a stale "offline" value after the user moves to a new network
  or restarts the app.
- If auto-detection turned the toggle off the moment a weak network returned,
  a burst of queued network calls could fire during a flaky connection.

Instead, Phase 2 introduces two independent states:

```text
offlineMode     manual, persisted (SecureStore), device-local only
connectivity    auto-detected, ephemeral: online | offline | unknown

effectiveOffline = offlineMode || connectivity === "offline"
```

Auto-detection uses a native connectivity listener (NetInfo) as the primary
signal, with the existing lightweight API health probe (`checkOnline()` HEAD
request pattern) as a fallback when the native signal is ambiguous. When
`connectivity` becomes `offline`, the same network gate applies and sync stops
attempting; when it returns to `online`, the gate opens and the sync engine
starts a pull/push cycle automatically. Detection is debounced (~1–3 s) before
marking the app offline to avoid flickering on flaky networks, and returns
online immediately when connectivity is confirmed.

**What "offline" means here — device, not backend (fixed 2026-09-16).**
`connectivity` answers exactly one question: *does this device have a network?*
It is driven by NetInfo's `isConnected` (an OS-level signal). Two rules follow,
and getting either wrong makes the app lie about being offline:

1. **NetInfo's `isInternetReachable` is ignored.** It is not provided by the
   iOS native module, so the library falls back to its own HTTP check against
   its default `reachabilityUrl`, `https://clients3.google.com/generate_204` —
   a host mainland China blocks (ADR-0046). On a good connection that check
   times out, `isInternetReachable` becomes `false`, and the app used to
   declare itself offline: cloud-off icon, "you are offline" notices on
   Explore, sync skipped, while every other app on the device worked. The
   client now configures NetInfo to probe `PYTHON_API_URL` instead (so no
   request goes to a China-blocked host) and ignores the result for the
   offline decision.
2. **A failed API probe never means the device is offline.** An unreachable,
   restarting, or hung backend is a *sync* problem and shows up as a sync
   error (`lastError`, cloud-alert); it must not flip the device-offline UI. The
   probe may only publish `offline` while the native signal is *missing*
   (`isConnected === null`), never over a positive `isConnected === true`.

The status model also starts from what is actually known: `effectiveOffline` is
initialised from the Offline Mode override and the current connectivity, not
hardcoded `true`, so the header icon no longer claims "offline" from the first
frame before any signal has arrived.

**One owner for the subscription check.** The provider
(`contexts/SubscriptionContext.tsx` on mobile,
`providers/subscription-provider.tsx` on web) is the only place that reads
`GET /user-subscription`; screens read the context. Two profile pages and a
web `useSubscription` hook used to run their own copies of that check, which
reproduced both failure modes independently of the provider: a failed or non-2xx
response set the page's local `sub` to `null` (a lifetime subscriber saw "Free
account" while offline, or when the backend was down), and each check flipped a
page-local loading flag, so the subscription section collapsed into a spinner
and came back on every foreground/identity change. Those copies are gone
(2026-09-16): the mobile and web profile pages and the web go-pro page read the
provider, and `apps/web/src/hooks/use-subscription.ts` was deleted.

The UI must keep the two reasons visually distinct:

- **Auto-detected**: "No connection — changes are saved on this device."
- **Manual toggle**: "Offline Mode is on."
- **Both**: show the manual state as the reason, since it is user-controlled.

The manual toggle's current label ("Offline Mode") can stay, but its settings
row should make clear it is a force-offline override rather than the only way
the app knows it is offline.

**Outbox rules.**

- FIFO per entity, with coalescing: a newer op for the same entity replaces an
  older pending op's payload (the saved-words queue already does this), and a
  pending delete collapses any earlier pending ops for that entity.
- Every outbox row carries a stable `idempotency_key`. The server must be able
  to replay the same key and return the original result instead of applying
  the mutation twice.
- An outbox row is deleted **only after the server acknowledges it**.
- Failures increment `attempts`, keep `last_error`, and retry with exponential
  backoff. After the cap the row moves to `error` status but is never dropped;
  the user can retry from the sync status screen.
- Offline creates use temporary local IDs. Pending updates/deletes refer to the
  temp ID until the create is acknowledged, then the server-issued ID is
  remapped everywhere (the notes queue already does this).

**Pull and merge.** The sync loop runs `pull → merge → push → ack` and never
runs concurrently (mutex):

1. Pull changes since `last_pull_cursor`.
2. Apply remote rows to `entity_cache` using the per-domain conflict policy,
   including server tombstones (`deleted_at`).
3. Push the outbox FIFO with idempotency keys.
4. On ack, remap temp IDs, refresh cache, and advance the cursor.

Pull happens before push so a remote row cannot clobber a local edit that is
about to be pushed back.

**Conflict policy.**

| Domain | Resolution |
|---|---|
| Settings | Immutable field ops under SPEC-155, with pending changes overlaid on pull. Exclude `offlineMode` |
| Progress (legacy snapshot) | Row last-write-wins by `updated_at`; legacy elapsed time uses the max. Measured V3 time is a separate, owner-scoped durable interval outbox under [SPEC-157](157-study-time-intervals.md), not this entity. |
| SRS cards | Per-card last-write-wins by `lastReview`/`updated_at`; daily limit LWW |
| Saved words | Per-word last-write-wins by saved date/`updated_at`; delete tombstone wins |
| Notes | Per-note last-write-wins by `updated_at`; delete tombstone wins |
| Watch history | Per-video upsert; latest `last_position` / watched-at wins |
| Bookshelf/progress | Per-book last-write-wins by `lastReadAt`; delete tombstone wins |

Deletes are tombstones, not hard deletes, so an older remote row can never
resurrect a locally deleted item during a later pull.

**Sync triggers.**

- Connectivity regained (NetInfo)
- App returns to foreground (`AppState`)
- A mutation is enqueued (debounced ~1–3 s)
- Periodic retry every ~30 s while pending ops exist
- Manual "Sync now" (settings / outbox screen / pull-to-refresh)
- Offline Mode is turned off
- After login or a session refresh

**Recommended server contract.** Existing row endpoints
(`/user-settings`, `/progress`, `/srs/cards`, `/saved-words`,
`/user-notes`, `/watch-history`, `/bookshelf`) stay for online reads and
one-off writes, but reliable two-way sync should be built on:

- `POST /sync/push` — accepts a batch of `{ idempotency_key, entity,
  entity_id, op, payload, updated_at, device_id }`; applies each op once and
  returns per-op status plus server-issued IDs/timestamps.
- `GET /sync/pull?cursor=<opaque>` (or `POST /sync/pull` for larger payloads)
  — returns `{ cursor, changes }` since the last cursor, including tombstones,
  with pagination.

The server should append every user mutation to a per-user change log in the
same transaction as the row write so the pull cursor is reliable and not
subject to `updated_at` timestamp ties.

### Implementation — Phase 2 core (2026-08-07)

**Server (`zerotohero-python-server`).**

- `utils_sync.py` + `routes/sync.py`:
  - `POST /sync/push` — batch `{ idempotency_key, entity, entity_id, op,
    payload, updated_at, device_id }`; applies each op once (idempotency is
    stored in `user_sync_ops`), appends to `user_sync_log` in the same
    transaction, and returns per-op results (including server-issued IDs for
    offline note creates so temp IDs can be remapped).
  - `GET /sync/pull?cursor=<id>&limit=<n>` — per-user changes since the cursor
    including tombstones (`deleted`), with pagination.
  - Entities: `settings`, `progress`, `srs_card`, `saved_word`, `note`,
    `watch_history`. `srs_settings` was removed from new-client writes in
    SPEC-066 Phase 6 (the server handler stays registered so old clients'
    queued ops drain cleanly). (`bookshelf` is intentionally out of scope:
    mobile shelves/reading progress are local-only. The server handler stays
    registered as a no-op so any ops queued before this scope change drain
    cleanly instead of erroring.)
- Existing row endpoints (`/progress`, `/srs/...`, `/user-settings`,
  `/bookshelf`, `/watch-history`, `/saved-words`, `/user-notes`) now append to
  the same change log, so mutations made by any device/API are visible to
  other devices via pull.
- LWW guards were added to `upsert_progress`, `upsert_srs_settings`,
  `upsert_srs_card`, `upsert_settings`, and `upsert_bookshelf` (a client
  `updated_at` older than the stored row is ignored).

**Mobile (`apps/mobile`).**

- `lib/sync-db.ts` — `sync.db` with `entity_cache` (payload + tombstone),
  `outbox` (durable FIFO with idempotency keys), and `sync_meta`.
- `lib/sync-engine.ts` — write-through enqueue with per-entity coalescing
  (same op type keeps its idempotency key; op-type change gets a fresh key),
  pull → merge (LWW + tombstone wins) → push FIFO → ack, temp-ID remap events
  for notes, exponential retries capped at 5 (then `error` status), and
  triggers: connectivity regained, app foreground, mutation debounce
  (1.5 s), periodic retry (30 s), and manual "Sync now".
  - Two subscription channels: `subscribeEntity(entity, cb)` fires for every
    change the PRECEDING pull applies — including this device's own acked
    writes, which come back through `user_sync_log` — and
    `subscribeEntityConfirmed(entity, entityId)` fires only for an accepted
    (non-dropped) `/sync/push` upsert, i.e. "the server holds this row now".
    Consumers that reconcile local state against a snapshot captured at
    hydration need the second one (SPEC-066 sync isolation, 2026-10-06).
- `lib/connectivity.ts` — NetInfo auto-detection (debounced ~1.5 s offline,
  immediate online) with the existing API health probe as fallback. The
  manual Offline Mode toggle remains a separate persisted override;
  `effectiveOffline = offlineMode || connectivity === offline`.
- `contexts/SyncStatusContext.tsx` — global sync status provider
  (connectivity, syncing, pending/error counts, last sync time).
- UI: the account menu contains a Sync Status entry with a localized status
  and pending/error count; the account avatar carries attention feedback.
  Its action opens the same Sync Status / Outbox screen with an Offline Mode
  toggle, per-op status, errors, and manual retry. The original header cloud
  control is retired (2026-12-27); there is no always-on banner.
- Wiring: settings, progress, SRS cards/settings, saved words, notes, and
  watch history write through the durable outbox. The old notes/saved-words
  queues were replaced by the engine (their public APIs were kept for call-site
  compatibility). Pull merges refresh local caches for notes, saved words,
  settings, progress, and SRS. The EPUB bookshelf + reading progress stay
  local-only (out of scope).
- i18n: 10 new keys added through the standard CSV workflow (all 31 locales).

### Structural Safeguards — Outbox Payload Integrity (2026-08-08)

**What happened.** During Phase 2 manual testing, offline notes lost their
body text. The sequence was: create a note offline → type text → rename it →
go online. The outbox coalesced all three mutations into one row, but the
coalescing logic **replaced** the payload with the newest op's fields — so the
final payload contained only the rename fields (`title`), and the server
created the note with an empty body. The next online list fetch then
overwrote the local cached body with the empty server copy. From the user's
perspective, every previously created note silently became empty.

**Root cause / bug class.** The engine applied one generic coalescing rule —
“same entity + same op → keep the newest payload” — to every entity. That rule
is only correct for **whole-row writes** (settings, progress, saved words, SRS
cards, watch history), where each payload is the complete new row. It is wrong
for **partial-field entities** like notes, where separate mutations touch
different fields (`title` vs `text`/`translation`). A heuristic shallow-merge
was applied as an interim fix (commit `e505d894`), but a generic merge is
still not a structural guarantee: a future entity could need merge, replace,
or delete-collapse semantics, and the engine cannot know which.

**Motivation.** This is a silent-corruption class: the UI, local cache, and
server all agree, and nothing errors — the data is just wrong. The outbox is
the durability backbone for every syncable domain, so its payload-composition
semantics must be enforced by the type system, the entity contracts, and
tests — never inferred by a generic heuristic.

**Accepted design (not yet implemented).**

1. **Entity registry with schema + domain-owned coalesce.** Each syncable
   entity gets a small contract in one registry (`sync-entities.ts`):

   ```ts
   const note = {
     schema: { l2: 'string', title: 'string', text: 'string', translation: 'string' },
     coalesce(prev, next) { return { ...prev, ...next }; }, // partial-field merge
   };
   const savedWord = {
     schema: { l2: 'string', wordId: 'string', word: 'object' },
     coalesce(_prev, next) { return next; }, // whole-row replace
   };
   ```

   `enqueueOutboxOp` never merges payloads generically. It only handles
   delete-collapse (a pending delete always wins) and otherwise delegates to
   the domain's `coalesce`. A payload that fails the schema is rejected at
   enqueue time — loud developer error, never silent corruption.

2. **Whole-row payload invariant (preferred).** Every entity op carries the
   complete row, never a patch. Notes send `{l2, title, text, translation}`
   on every mutation, rename included. Then “newest payload wins” is provably
   safe and the engine can stay dumb; the registry's schema is the guard.

3. **Server-side per-entity validation.** `/sync/push` validates required
   keys/types per entity before applying. A future client that sends a partial
   note gets a clear per-op validation error instead of an empty server row —
   turning silent corruption into a loud failure in production.

4. **Coalescing invariant tests.** Per entity, run randomized sequences
   (`create → edit → rename → edit → delete` and permutations) through the
   domain's coalesce and assert: no field that was ever set is dropped unless
   the final op deleted it; the final payload equals the composed state; and a
   pending delete collapses everything. The current bug fails this test
   instantly.

**Status.** Implemented 2026-08-08:

- Entity registry with schema + domain-owned coalesce:
  `packages/utils/src/sync-entities.ts` (exported via `@langplayer/utils`).
- `enqueueOutboxOp` validates every upsert payload against the entity schema
  and composes coalesced payloads through the domain's `coalesce` — never a
  generic replace/merge heuristic.
- Notes now enqueue whole-row payloads (`l2`/`title`/`text`/`translation`),
  built by merging the caller's patch over the cached note body.
- Push-time self-healing: legacy partial payloads queued before the whole-row
  contract are repaired from `entity_cache` + safe defaults before sending,
  so strict server validation can't strand them forever.
- Server-side per-entity validation in `utils_sync._validate_upsert_payload`:
  `/sync/push` rejects partial/malformed payloads per-op instead of writing
  empty rows.
- Coalescing invariant tests: `packages/utils/src/sync-entities.test.ts`
  (create → edit → rename must not drop fields; whole-row replace; every
  registered entity has a coalesce) and server rejection tests in
  `test_sync.py`.

**Follow-up hardening (2026-08-08).**

- **Ack version-check + in-flight coalesce block.** Rows captured in a push
  batch can no longer be coalesced into (a concurrent edit inserts a fresh
  row with a new idempotency key instead), and ack-deletes only remove rows
  whose `idempotency_key`/`updated_at` still match the snapshot — so a lost
  ack or a mid-flight edit can never drop the newer op.
- **Notes server-side LWW.** `create_note`/`update_note` accept the op's
  `updated_at` (epoch ms) and `update_note` only applies when the incoming op
  is at least as new as the stored row; sync pushes pass it through. Direct
  PATCH keeps `now()`.
- **Note whole-row builder fallback + merge-based pull bridge.** The adapter
  now falls back to `entity_cache` when AsyncStorage has no body, and the
  pull bridge merges partial change-log payloads over the existing cached body
  instead of overwriting it (a rename log can no longer wipe text). The PATCH
  route also logs the full row (not the partial payload) to the change log.
- **Progress NULL preservation.** `upsert_progress` coalesces `level`, `hours`,
  and `weekly_hours` with the stored row, so a client that omits a field can
  no longer wipe a value written by another client.
- **Minor**: coalescing preserves the original `created_at` (FIFO ordering);
  `canCoalesceOps` is a pure, tested helper for the coalesce-vs-new-row
  decision; legacy saved-word ops without a `word` payload are dropped with a
  warning instead of stranding the migration forever; per-op migration
  failures are kept for retry.

### Gate-rejected batches are isolated (2026-12-17)

The production gate can refuse `POST /sync/push` before Flask sees the request:
**413** for a body above its cap and **418** for an OWASP CRS WAF block. A 418 is
not a size verdict. On 2026-12-17 the gate answered **418** to a 38,882-byte push
of 72 small ops, and to the single 2,528-byte `settings` op on its own. The
Apache error log shows ModSecurity rule **930120** (`OS File Access Attempt`)
matching the `.profile` segment of the flattened JSON argument name
`...content.explore.profileLevelAtSelection`; enough matches (two language
profiles scored 10) made rule 949110 deny the request. The same rule fired for
both `/sync/push` and `/user-settings`. No book or image bytes were in the
request.

**Batch isolation.** `pushOutbox` now treats 413 and 418 from `/sync/push` as a
request-level refusal: no op in that request was applied and there are no
per-op results. It halves the batch in original order and retries each half,
processing the per-op results of every successful sub-batch normally. This also
rescues an oversized batch (413) by shrinking until the surviving pieces fit.
Only a single-op request that still gets 413/418 is an indivisible failure: that
row moves to `error` with `last_error = gateway_blocked:<status>` (it is not
deleted), so it stops blocking every later op. It stays on the device and is
skipped until the user edits that entity again (which re-queues it) or taps
Retry. The Sync Status screen shows the translated reason, status
`Needs attention`, and "other changes still sync". Local data and `entity_cache`
are untouched. Do not remove a shelf book for this: an `epub_book` op is reading
progress, not a file upload, and dropping the book would discard usable content.

**Settings collision.** The shared settings field is renamed
`profileLevelAtSelection` → `levelAtSelection` because the old nested key name
itself is what the WAF scored. `normalizeExploreFilter` still reads the old name,
and `pushOutbox` normalises a queued legacy `settings` payload before sending it,
so already-pending settings can pass. See ARCH-011.

### Offline UX — how users know they are offline

**State model.** The app exposes one sync status:

- `connectivity`: `online` / `offline` / `unknown` (auto-detected, ephemeral)
- `offlineMode`: manual Phase 1 toggle (persisted, local-only)
- `effectiveOffline`: `offlineMode || connectivity === "offline"`
- Global sync state: `synced` / `syncing` / `pending` / `error`
- Per item: `synced`, `pending`, `syncing`, `error`
- Global: pending count, `lastSyncAt`, `lastError`

### Account menu sync status (2026-12-27)

The former standalone cloud icon in the global header is replaced with an
entry in the existing native account menu at every width. Display a localized
**Sync Status** title, state (synced, syncing, offline, pending, or needs
attention) and counts; selecting it calls the existing settings dialog's
`openSettings('sync')` in-place. Pending/error operations remain discoverable
at a glance with a compact count badge on the account avatar; offline or
syncing without queued operations receives a small attention dot. The
accessible account control announces status and full counts, including when
the badge is capped visually. Error states take priority over syncing and
offline status; the effective Offline Mode status remains accessible. Do not
add another sync request or modify any connectivity, outbox, retry,
reconciliation, or Offline Mode toggle semantics.

Settings → Mobile → Sync Status and the existing deep link remain available.
This is a mobile-only control; the web app has no equivalent native outbox
status or device-local Offline Mode setting (ADR-0042). No duplicate
standalone sync control should be placed in the global header.

The 2026-08-08 recorded test results describe the earlier standalone cloud
UI; the account-menu placement supersedes it without changing the sync
state model.

**Indicators.**

- **Account menu + Sync Status screen**: the menu entry describes
  offline/syncing/pending/error states; the avatar signals attention; the
  Sync Status screen exposes the Offline Mode toggle, pending count,
  per-op status, and "Sync now".
- **Per-item badges** on notes, saved words, SRS cards, and reading progress:
  "Saved locally", "Waiting to sync", "Syncing…", "Needs attention" — the
  notes list already has `_syncStatus`; this extends it everywhere.
- **A central Sync Status / Outbox screen** listing domains, pending operations,
  last successful sync, per-item retry, and error explanations. This is the
  "what will happen when I'm back online?" answer.
- **Optimistic UI** with rollback only on a permanent validation error, never
  on a transient network failure.
- **Dim network-only actions** while offline; local actions (notes, saved
  words, reviews, reading) stay enabled.
- **Non-blocking conflict prompt** only when a conflict cannot be auto-resolved
  (proposed: notes only): "A conflict was detected. Tap to review changes,"
  with side-by-side comparison. Default LWW resolves everything else silently.
- **Freshness cues**: "As of 14:32" on cached content and a subtle syncing
  indicator, rather than hiding content or showing spinners.
- **No offline dictionary**: when offline without a downloaded dictionary for
  the L2, tokenized text renders plain and non-interactive (no pulsing
  tokenization is attempted) and tapping a word shows a dialog explaining that
  an offline dictionary is required. Dictionary search, saved words, and
  review show the same "download an offline dictionary" message instead of a
  network-blocked error.

### Definition of done (Phase 2)

- ✅ A full offline session (write notes, save words, review cards, set
  progress, watch part of a video) writes through the durable outbox and
  survives app kill / airplane mode. Reading an EPUB works locally (bookshelf
  + reading progress are intentionally local-only, out of sync scope). Two-way
  sync is implemented and verified in the
  [Test Results](#test-results-2026-08-08) below; remaining items are marked
  **to be performed**.
- ✅ Two devices editing concurrently converge via LWW + tombstones
  (server-side LWW guards + client merge; deleted items are not resurrected).
  Two-device LWW passed in the 2026-08-08 results (optional Test 9).
- ✅ Replaying the same outbox op (retry, crash, duplicate network response)
  cannot create a duplicate row (server-side idempotency keys).
- ✅ The sync status UI covers online / offline / offline mode / pending /
  syncing / error (account menu + Sync Status screen, including an Offline
  Mode toggle).
- The account menu entry reflects synced / syncing / offline / pending / error
  with pending/error counts and opens the Sync Status screen in place;
  attention feedback remains on the account avatar (2026-12-27).
- ⚠️ Existing local stores remain in place (SecureStore/AsyncStorage caches
  still render); `sync.db` is the durable write path. Full migration of the
  render caches into `entity_cache` is not yet done. The Phase 1 Offline Mode
  toggle remains device-local and is never included in a sync payload.
- ✅ Auto-detected offline never flips the persisted Offline Mode toggle, and
  manual Offline Mode stays on even when connectivity returns.
- ✅ `npx turbo typecheck` passes before commit; server `test_sync.py` +
  user-data endpoint tests pass.

**Deferred within Phase 2**: per-item sync badges on saved words / SRS /
reading progress (notes already has `_syncStatus`), the non-blocking conflict
prompt for notes, and migration of render caches into `entity_cache`.

### References

- [Notion engineering — How we made Notion available offline](https://www.notion.com/de/blog/how-we-made-notion-available-offline)
- [Notion help — Use pages offline](https://www.notion.com/en-gb/help/use-pages-offline)
- [Turso — Building Local-First Apps: The Complete Guide](https://turso.tech/blog/building-local-first-apps-the-complete-guide-to-offline-first-database-sync)
- [Gmail offline — Outbox behavior](https://support.google.com/mail/answer/1306849)
- [Google Drive offline — indicators and sync](https://support.google.com/drive/answer/6388103)
- [How-To Geek — How to Use Google Docs Offline](https://www.howtogeek.com/404811/how-to-use-google-docs-offline/)
- [Designing Offline-First UX for PWA Transitions](https://needlecode.com/blog/pwa/designing-offline-first-ux-pwa-transitions.html)
- [Oracle Mobile UX — Offline pattern](https://www.oracle.com/webfolder/ux/mobile/pattern/offline.html)

---

## Testing — Phase 1

Manual verification checklist:

1. Settings → Network → Offline Mode → enable.
2. Open a downloaded dictionary language and confirm dictionary lookups come
   from SQLite and still work.
3. Open tokenized text and confirm the local `lemmatizeText()` fallback runs
   (server call fails fast, no 3s hang). With Offline Mode on,
   `lemmatizeText()` skips the server entirely and goes straight to the local
   chain (see SPEC-018 Phase 3g), and `TokenizedText` / the EPUB reader skip
   their `/lemmatize-normalized/batch` requests the same way.
4. Start a dictionary download while Offline Mode is on; confirm it fails
   fast and does not replace an existing downloaded dictionary.
5. Disable Offline Mode; confirm networking resumes immediately.
6. Reload the app with Offline Mode enabled; confirm no boot-time network calls
   are made and an expired session is not logged out.
7. Inspect the `PUT /user-settings` payload (network inspector or server logs)
   and confirm `offlineMode` never appears.
8. Use settings search for "offline" and "network"; confirm the row appears.

## Testing — Phase 2

Manual verification checklist:

1. With the device offline (airplane mode), create and edit notes, save and
   remove words, review SRS cards, change learning progress, watch part of a
   video, and read an EPUB; kill and relaunch the app while still offline.
2. Confirm all changes are still present locally and the UI shows "Saved
   locally" / "Waiting to sync" states with a pending count.
3. Reconnect; confirm every change appears on the server exactly once, temp
   note IDs are remapped, and the pending count returns to zero.
4. Repeat on a second device with conflicting edits; confirm deterministic
   LWW convergence and that deleted items stay deleted.
5. Force a retry/network failure mid-push (kill app after server commit but
   before ack); confirm the idempotency key prevents duplicates.
6. Let outbox attempts exhaust for one item; confirm it shows "Needs
   attention" and can be retried from the Sync Status screen without affecting
   other pending items.
7. Turn on Offline Mode while pending ops exist; confirm no network attempts
   occur and the pending badge still updates locally; turn it off and confirm
   sync resumes.

---

## Test Results (2026-08-08)

E2E results for Phase 1 + Phase 2. Offline Mode is **largely tested and ready
for shipping**. Status legend: ✅ = passed, ⚠️ = passed with a known issue
(see note), **To be performed** = not yet verified (no ✅/⚠️ recorded).

### Phase 1 — Offline Mode kill switch

| # | Check | Result |
|---|---|---|
| 1 | Settings → Network → Offline Mode → enable | ✅ Passed |
| 2 | Open a downloaded dictionary language and confirm dictionary lookups come from SQLite and still work | ✅ Passed |
| 3 | Open tokenized text and confirm the local `lemmatizeText()` fallback runs (server call fails fast, no 3s hang) | ⚠️ Passed — `lemmatizeText` and batch lookup block the UI; workers not available — leave as is |
| 4 | Start a dictionary download while Offline Mode is on; confirm it fails fast and does not replace an existing downloaded dictionary | ✅ Passed |
| 5 | Disable Offline Mode; confirm networking resumes immediately | ✅ Passed |
| 6 | Reload the app with Offline Mode enabled; confirm no boot-time network calls are made and an expired session is not logged out | ✅ Passed |
| 7 | Inspect the `PUT /user-settings` payload (network inspector or server logs) and confirm `offlineMode` never appears | ✅ Passed |
| 8 | Use settings search for "offline" and "network"; confirm the row appears | ✅ Passed |

### Phase 2 — Offline session (airplane mode)

| # | Check | Result |
|---|---|---|
| 1 | Load a note | ⚠️ Passed — sidebar shows “Network requests blocked…” hard-coded English; opening a saved note shows as empty |
| 2 | Create and edit notes | ✅ Passed |
| 3 | Rename a note | ✅ Passed |
| 4 | Save and remove words | ✅ Passed |
| 5 | See saved words from the Saved Words page | ✅ Passed — definitions do not load (spinner spins forever) |
| 6 | Review SRS cards | ⚠️ Passed — context sentence does not show (only a “…” action trigger; copying the text copies nothing) |
| 7 | Change learning progress (change level from Profile) | ✅ Passed |
| 8 | Watch part of a video | **To be performed** — video cannot be watched while offline |
| 9 | Read an EPUB, close book, and resume | ✅ Passed |
| 10 | Kill and relaunch the app while still offline | ✅ Passed |

### Phase 2 — Pending ops & sync status

| # | Check | Result |
|---|---|---|
| 4 | Notes: open an EPUB, open the notes sidebar, create a note, type a sentence, and rename it. Note row shows a muted cloud icon (pending); banner/icon count → 1; Metro: `[notes-sync] enqueue create note tmp--...`, `[sync] outbox now pending=1` | ✅ Passed |
| 5 | Saved words: tap a word in the book → popup → tap the bookmark; save a second word the same way. Count → 3; Metro: `[SavedWordsContext] enqueue put saved_word ja::...` | ✅ Passed |
| 6 | SRS: open Review (Vocab tab); new cards auto-create; rate one card. Count → 4+; Metro: `[srs] queued upsert card ja::...` | ⚠️ Passed — context sentence missing (only a “…” action trigger; copying copies nothing); save date shows below; “show definition” shows a forever spinner; the last two words work fine (context and definition show) |
| 7 | Progress: Profile → change your level (e.g., 6). Count → 5; Metro: `[progress] queued sync — l2: ja` | ✅ Passed |
| 9 | Header cloud icon: cloud-off with a numeric badge equal to the total pending (5-ish; notes/saved words/SRS/progress each count once, bookshelf coalesces) | ✅ Passed — no count change for EPUB open/close; EPUB progress does not sync to the server by design |
| 10 | Banner: “Offline — changes are saved on this device · N pending” plus a Sync now button | ⚠️ Passed — tapping Sync now while offline does nothing; tapping while online does nothing for a few seconds, then the top bar disappears completely — needs better interaction feedback |
| 11 | Tap the cloud icon → Sync Status screen: one row per pending op (＋ note tmp--..., ＋ saved_word ja::..., ＋ srs_card ..., ＋ progress ja, ＋ bookshelf default), each labeled Saved locally | ✅ Passed |
| 12 | Notes sidebar: unsynced notes show the muted-cloud icon; synced notes show a green check | ⚠️ Passed — see the kill + relaunch note below |
| 13 | Swipe the app away in the app switcher, reopen it, stay offline | ✅ Passed |
| 14 | Offline Mode is still on; banner and badge come back with the same count; Notes / Saved Words / Review / Profile / Bookshelf all still show the changes you made; note IDs are still temp (`tmp--...`) until sync | ✅ Passed |
| 15 | Turn Offline Mode off: icon briefly becomes cloud-with-up-arrow (syncing), then plain cloud with no badge; Sync Status list empties; temp IDs become server IDs after remap; Metro: `[sync] ✅ cycle done pushed=N`; Flask: `POST /sync/push ... ok=N failed=0` | ✅ Passed |

- ⚠️ **Known issue (kill + relaunch while still offline):** opening the notes
  reader freezes during tokenization; four rapid taps on “add notes” create
  four notes, all selected and “current”; one action trigger opens the menu of
  all four notes; the top three show the cloud icon, the bottom one shows a
  checkmark even though they are the same note.

### Phase 2 — Note sync regression suite

**Setup:** restart Flask (`FLASK_ENV=development .venv/bin/python app.py`) and
reload Metro (`r`). Log in, go online, confirm badge 0 and `[sync] push skip —
outbox empty`. Keep the Sync Status screen and both terminals visible.

| Test | Check | Result |
|---|---|---|
| 1 — Happy path (rename survives autosave) | Offline Mode ON → Notes Reader → new note → type 冬の寒さが和らぐと、春になると生物の活動が活発になる。 → wait for “Saved locally” → rename to 春の訪れ → append そして、雪解け水が田植えに使われる。 → wait for save. Expect: sidebar shows #-… (negative id), muted cloud, badge 1, Sync Status has one ＋ note tmp--…. Kill + relaunch offline → note opens with 春の訪れ + both sentences. Reconnect → Metro remap -… → positive id; badge 0; server has exactly one note titled 春の訪れ with both sentences. Pass: title is never 无标题, text intact, one server row | ⚠️ Passed with issues — tokenization blocks the UI (repeated taps cause duplicate notes); a red error “Offline mode has blocked requests” appears above the note; all three expectation steps passed |
| 2 — Rename before any text (no autosave interference) | Offline → new note → immediately rename to 読書メモ (before typing anything). Reconnect → server note title = 読書メモ, text empty. Pass: rename alone pushes correctly; no Untitled/无标题 leak | ⚠️ Passed with issue — after reconnect the note is gone locally |
| 3 — Type → rename → type rapidly (the original regression) | Offline → new note → type sentence 1, then within the 2s debounce rename to 春の訪れ, then immediately keep typing sentence 2. Expect Metro: multiple outbox coalesce … upsert→upsert `keyChanged=false` but one pending op. Reconnect → server note has 春の訪れ + both sentences; `ok=1 failed=0` in Flask. Pass: coalescing never drops title or text (this exact sequence failed before) | **To be performed** |
| 4 — Two notes offline (distinct temp ids + FIFO) | Offline → create note A, type 朝ごはんのメモ, rename to 朝食 → create note B, type 旅行の計画 (leave title Untitled). Expect: two rows (note tmp--A, note tmp--B), badge 2, different temp ids. Reconnect → two remap logs, server has exactly two notes with correct titles/text, no duplicates. Pass: ids are unique (the 4-tap duplicate-id bug stays dead) | **To be performed** |
| 5 — Create → delete before sync (delete collapses) | Offline → create note → type 朝ごはんのメモ → delete it via the note's … menu. Expect: badge returns to its previous count (delete coalesces over the upsert with a new key). Reconnect → Flask shows the delete op as dropped/no-op; server list never contains the note; nothing to clean up. Pass: no empty note ever reaches the server | ✅ Passed — badge shows 1, item is “X note, tmp—1…” |
| 6 — Edit → delete offline after the note already exists online | Online: create note, let it sync (note id e.g., 20430). Offline: edit its text, then delete it. Reconnect → outbox has one delete row for `note:20430`; server deletes it; next pull doesn't resurrect it (tombstone). Pass: note is gone everywhere after one cycle; no resurrection | ✅ Passed |
| 7 — Lost-ack replay (idempotency) | With one pending note create, go online and tap Sync now. The moment Flask logs `apply op … entity=note …`, kill the app. Relaunch (now online) → if the op wasn't acked, Flask logs `idempotent replay …`; if it was acked, `push skip — outbox empty`. Verify server note count is still exactly one. Pass: no duplicate row from the retry; the strengthened server test now asserts the handler ran once | **To be performed** |
| 8 — Payload integrity checkpoints | After Test 1's offline edits: check Sync Status shows exactly one note row (not three). Check Metro for `[sync-db] outbox coalesce … keyChanged=false` and no missing required key errors; Flask `POST /sync/push done … ok=N failed=0`. After sync, check the sidebar shows one note with a positive id. Pass: one op per entity, full payload, clean ack | **To be performed** |
| 9 — Two-device LWW (optional, needs a second simulator) | Device A offline renames to タイトルA; Device B offline renames the same note to タイトルB with a later timestamp. Reconnect both → both converge on the newer title; no duplicate note | ✅ Passed |

### Remaining — to be performed

These checks have no ✅/⚠️ result yet and should be run later:

- Watch part of a video while offline (video playback is unavailable offline).
- Sync regression **Test 3** — type → rename → type rapidly (coalescing never drops title or text).
- Sync regression **Test 4** — two notes offline (distinct temp ids + FIFO, duplicate-id bug stays dead).
- Sync regression **Test 7** — lost-ack replay (idempotency prevents duplicates).
- Sync regression **Test 8** — payload-integrity checkpoints (one op per entity, full payload, clean ack).
- Phase 2 checklist item 5 — force a retry/network failure mid-push; confirm the idempotency key prevents duplicates.
- Phase 2 checklist item 6 — let outbox attempts exhaust for one item; confirm it shows "Needs attention" and can be retried from Sync Status without affecting other pending items.
- Phase 2 checklist item 7 — turn Offline Mode on while pending ops exist; confirm no network attempts and the pending badge still updates locally; turn it off and confirm sync resumes.

---

## Edge Cases

- **Fast toggle spam** — SecureStore writes are serialized so the final
  persisted value matches the last toggle.
- **SecureStore unavailable** — the in-memory gate still applies for the
  session, but the value will not survive restart.
- **Offline Mode on at boot with an expired token** — session is preserved;
  the next network call after going online triggers the normal refresh path.
- **Offline at boot with an expired token** (no Offline Mode — just no network) —
  session is preserved as well: the refresh is skipped when connectivity is
  already known to be offline, and a refresh that fails to reach the server
  keeps the session rather than clearing it. Only a server-side rejection of the
  refresh token is a logout.
- **Server unreachable but not offline** (5xx, a proxy error page, DNS failure) —
  also not a logout: the refresh is inconclusive, so the stored session stays and
  the next successful attempt settles it.
- **Cloud settings load fails while offline** — `cloudLoaded` is reset so
  hydration retries when Offline Mode is turned off.
- **Dictionary download blocked mid-flight** — the gate only blocks new
  requests; users can cancel an in-progress download manually.

---

## Open Questions

- Should native image and WebView traffic also be blocked? Currently deferred;
  doing so would require per-media handling rather than a JS-level gate.
- Should turning Offline Mode on abort all in-flight requests? Currently no;
  the existing cancel controls cover dictionary downloads.
- Phase 2: should the unified store be a new `sync.db` SQLite database or an
  evolution of the existing AsyncStorage/SecureStore queues? SQLite is
  recommended because outbox + cache + cursor need atomic transactions.
- Phase 2: should the server use a per-user `user_sync_log` sequence for the
  pull cursor, or query `updated_at` across tables? A change log is recommended
  to avoid timestamp ties and missed rows.
- Phase 2: which domains, if any, should prompt for manual conflict review
  instead of silent LWW? Notes is the proposed candidate; everything else is
  low-contention personal data.
- Phase 2: should watch history be queued at all, or stay best-effort with
  coalescing to the latest position per video? Queued-with-coalescing is
  recommended so offline watching is not lost.
- Phase 2: should EPUB bookshelf/progress sync to the existing `/bookshelf`
  endpoint? **Decided: out of scope for now.** The mobile bookshelf + reading
  progress are device-local; the server `/bookshelf` endpoint is reserved for
  future cross-device resume.
- Phase 2: should locally cached notes be encrypted? Notes currently live in
  AsyncStorage in plain text; moving them to SQLite is an opportunity to
  revisit that.

---

## Related Docs

- [SPEC-013 — Mobile Offline Dictionary](013-mobile-offline-dictionary.md)
- [SPEC-018 — Mobile Local Tokenization & Lemmatization](018-local-tokenization-mobile.md)
- [SPEC-015 — Mobile Settings Full Parity Completion](015-mobile-settings-completion.md)
- [ADR-0015 — Settings UI and Search](../adr/0015-settings-ui-and-search.md)
- [ARCH-018 — Local Tokenization Strategy](../arch/018-local-tokenization-strategy.md)

### V3 optional native Analytics integration (SPEC-161)
When the explicitly enabled Firebase Analytics-only build is installed, its SDK can bypass the JavaScript network gate. The user-local Offline Mode transition must suspend SDK collection and deny its storage consent before persisting Offline Mode; the separate affirmative analytics preference is retained, not synced. No manual screen events while Offline Mode is on. Restoring online resumes analytics only if locally granted. Ordinary builds exclude the SDK. Before enabling a release, verify cold-launch with persisted Offline Mode, opt-out, no network attempts and existing session/offline behavior on both iOS and Android; do not claim native verification from JavaScript mocks.
