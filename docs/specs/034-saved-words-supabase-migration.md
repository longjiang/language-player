# SPEC-034: Saved Words — Supabase Row-Level Migration (Complete)

> **Implemented follow-on (release verification pending):** [SPEC-153](153-saved-word-context-sources.md) governs navigable saved-word source identifiers, unified attribution cards, legacy resolution and occurrence identity migration.

## Durable AI-generated definition snapshot (2026-12-22)

A saved LLM entry carries an optional `entrySnapshot` containing its original
definition language and a bounded dictionary-entry payload. Capture it on
save from the displayed entry only when the ID matches the saved ID (including
the scoped hash alias). Store it in the authoritative saved-word row JSONB;
old clients may omit it and must never erase an existing snapshot. GET, PUT,
offline sync and local hydration preserve it. Legacy enrichment uses a
conditional authenticated PATCH on the existing row and a snapshot-only
sync event: it cannot recreate a deleted word or outrank a local tombstone. The first valid snapshot wins;
unsaving the exact word removes it with the saved row. No raw contextual
sentences or model prompts are copied into the snapshot. The generated
dictionary cache is a convenience, not the authoritative saved definition.
Migration is additive and deployments without the new column retain the
legacy read/write behavior until migration is applied.


## Proposed Saved Words metadata index (2026-12-27)

**Status: proposed for owner review, not implemented.** The performance audit
in [ARCH-014 §4.1](../arch/014-saved-words-data-flow.md#41-performance-audit-metadata-before-card-hydration-2026-12-27)
confirms that the 16-record sequential correctness scan in build 76 is slow
for sparse Spanish Determiner and zero-match filters. Preserve its strict
Unknown semantics and existing row-sync contract while removing full-card
hydration from metadata selection. No migration, new endpoint, production
rollout, or persistent store choice is approved by this document.

### Recommended architecture

1. **Separate roster, filter metadata, and display content.** Keep existing
   saved-word identity, forms, first-save date, text/context, sync/tombstone,
   SRS and sorting logic authoritative. Build a lightweight owner/account
   (including anonymous namespace), exact L2 and saved-ID scoped projection
   containing only ID, first-save date, normalized POS, proficiency levels
   (scale/value/numeric, curriculum/provisional source), exact resolution
   state and dataset versions. POS/level state explicitly distinguishes
   not-yet-loaded, resolved with assigned values, resolved with no applicable
   value, and unavailable/stale/error. If the same exact entry lacks POS or
   level it belongs under the corresponding Unknown filter; unavailable
   metadata never does. Date-only behavior remains as in ARCH-014.
2. **Resolve metadata independently of definitions.** Seed from existing exact
   saved AI snapshots and verified local dictionary/cache entries, and seed new
   saves from the already-displayed exact entry. For legacy ordinary records,
   propose an additive SQL-only exact-ID metadata batch projection through
   Flask (not a per-word request or a new AI path); use bounded head aliases
   only to verify legacy IDs, not substitute homographs. Reuse the existing
   Word List minimal loader approach (SPEC-126), the current canonical and
   band/ladder sources (SPEC-124), including eligibility gating and Russian
   curriculum/POS enrichment. Project columns and level evidence without
   constructing/transmitting definitions, translations, pronunciation, audio,
   or unrelated entries; read a definition classification internally only
   where necessary to preserve the eligibility semantics. On native reuse
   installed dictionary and versioned SPEC-137 sidecar; resolve exact ID first
   and legitimate head fallback per existing band policy. Use a compact
   SQLite projection/sidecar join without parsing full entry_json when possible.
   Do not download a full dictionary to build the user's index. AI entries
   without an exact snapshot/cache remain unavailable, with no regeneration.
3. **Durable derived metadata, not a second saved-word source of truth.** Prefer
   an owner/L2-scoped local derived cache on both clients (candidate web
   IndexedDB; native existing SQLite). Reconcile differences against current
   saved roster after sync; immediately add/remove entries when saving or
   unsaving, drop deleted entries, cancel obsolete backfill, and purge on
   account switch/logout or clear-all according to existing owner isolation.
   Index POS, level and first-save date plus ordered ID; preserve multiple
   levels and combine filters against the same exact entry. Keep search,
   date-range/timezone semantics and newest-first ordering consistent. Do not
   persist inferred levels as user data or overwrite the durable AI snapshot.
   Current dictionary dataset and level-band/ladder version (and normalization
   schema version) identify validity; the cache is independent of display L1.
   On an unavailable/stale sidecar or network failure, report unresolved
   rather than fabricate Unknown. Any unverified cached version is not
   authoritative.
4. **Populate independent of scroll.** Read cached metadata at roster load;
   on a cold legacy roster, reconcile only missing exact saved IDs in bounded
   chunks (candidate 512 IDs per batch, one or two in flight, adaptive
   payload limits). Nonblocking population after roster load should not hold
   the first visible unfiltered card page. If a filter is selected while cold,
   prioritize its unresolved roster without unbounded concurrency. Show
   explicit completeness/progress and separate unavailable count. Abort or
   generation-guard updates when filter, owner, language, roster, or dataset
   changes; retain only valid completed chunks under their proper scope.
   Never claim that a partial result is globally empty. The current 16-row
   fallback may remain for older servers during staged compatibility rollout.
5. **Filter the compact index before constructing cards.** Query selected
   metadata on the full roster, return a stable newest-first page (48 matches),
   and hydrate rich definitions/pronunciation/context/source thumbnails only
   for matching visible rows plus the existing bounded lookahead. Scroll gets
   the next matching IDs; filters do not fetch full definitions or enqueue
   invisible cards merely to classify candidates. Reuse current exact-ID
   display caches where possible. Do not alter Review or quiz hydration.

**Decision requested before implementation:** agree on a bounded additive
Flask metadata projection and persistent local derived cache versus a purely
server-side per-owner index. The local-first option is recommended because
the entire saved roster is already local, supports anonymous and offline
sessions, avoids a Supabase schema/backfill, preserves existing CRUD and
reduces unnecessary work across filters/L1 changes. A server-side per-owner
materialized index would help extremely large cloud-only rosters but adds
RLS, privacy, invalidation and synchronization complexity. Decide exact
contract, storage/retention limits, version source and fallback semantics in
the next design pass; a new API or data storage choice requires approval.

### Performance and correctness acceptance gates

- Reproduce 4,000-word Spanish fixture (2% determiners and zero matches) and
  50,000-word stress roster; test first 48, next 48/exhaustion, warm reopen,
  rapid filter toggles, search/date intersections, owner/L2 switches, save,
  unsave, offline/missing sidecar, dictionary-version updates and legacy IDs.
- Warm 4,000-word filter response target <100 ms p95 on supported web and
  native, zero metadata network calls, zero full-entry retrieval for
  excluded candidates, and no filter-time LLM/translation requests. Report
  actual measured physical-device latency and memory as well as test fixtures.
- Cold 4,000-word complete metadata target at most 8 batches at 512 IDs (or
  document smaller payload/concurrency limits), no sequential 16-record
  waterfall, no full definitions in responses, raw payload target <600 KB
  for a representative single-level roster and benchmark at least 75%
  reduction against full-entry batch transport. Measure compressed and raw
  bytes, server SQL and serialization time, exact candidates scanned, calls,
  time-to-first complete page and total completeness (including zero matches).
  Target <2 s p95 to a complete first page/empty result on a defined 80 ms
  RTT test link, excluding first-time server provisioning; revise if measured
  backend latency shows a different attainable target. Never trade correctness
  for speed or turn incomplete scans into empty states.
- Visible card hydration remains lazy and separately timed (definition fetch
  count, L1 translation only when explicitly needed, first-paint, P50/P95
  completion). Report zero hydration for nonmatching cards on clean direct
  filter, and bounded visible/lookahead work for page/scroll. Record whether
  existing in-flight requests were cancelled or safely ignored. Compare cold
  and warm browser/native cases, including no downloaded dictionary and
  installed dictionary + correct band sidecar.
- HSK (all supported versions), CEFR provisional bands, Japanese curriculum,
  Russian curriculum, genuine unclassified POS/level, unresolved exact-ID
  homographs and recovered LLM snapshots agree with badge formatting; test
  scale/value-only canonical level normalization. The same fixture must yield
  the exact same matching IDs, order, unresolved counts and continuation on
  web/native. No personal record modification is needed for QA.

## Metadata
- **Spec ID**: SPEC-034
- **Feature**: Move saved-words storage from the Directus `user_data.saved_words` JSON blob to normalized `user_saved_words` tables in Supabase, with row-level CRUD through Flask on all three apps and a Directus blob mirror/reconciler for legacy Nuxt/Classic browser bundles
- **Status**: complete (2026-08-04)
- **Created**: 2026-08-02
- **Updated**: 2026-08-04 — split out of the full-database migration spec; remaining Directus migration → SPEC-039; video content migration → SPEC-038
- **ROADMAP Phase**: Phase 9: Backend Consolidation (cross-cutting)
- **See also**: [SPEC-039 (Full Database Migration)](039-full-database-migration-supabase.md), [SPEC-038 (Video Content to Supabase)](038-video-content-supabase.md), [ADR-0023 (Proxy GoTrue Through Flask)](../adr/0023-proxy-supabase-auth-through-flask.md), [ARCH-014 (Saved Words Data Flow)](../arch/014-saved-words-data-flow.md)

## Overview

Saved words previously lived as one large JSON blob (`saved_words`) inside the
Directus `user_data` table. Web and mobile uploaded the whole blob to Flask on
every change, Classic PATCHed the same blob directly, and last-writer-wins meant
deletes could silently resurrect. This spec replaced the blob with a
row-per-word `user_saved_words` table in Supabase so that "added once → added
everywhere, deleted once → deleted everywhere" is real behavior, while Classic
kept working through a Directus blob mirror during rollout.

The row API is **unconditional**: web and mobile are pre-launch, so there are no
client-side feature flags — both apps always use `/saved-words`, and the legacy
full-blob sync path was removed from their code. Classic's new bundle also uses
the row API.

**Terminology**: "Classic" (a.k.a. Nuxt/Classic) is the legacy Vue 2/Nuxt 2 web
app in `zerotohero-nuxt/`. An "old-Classic bundle" is a stale, pre-rollout
browser bundle of that app that still writes saved words to the Directus blob —
it is not a separate app or codebase. The updated Nuxt/Classic bundle uses the
Flask row API (Phases 2–4).

## Status (2026-08-04)

Implemented end-to-end and verified:

- **Phase 0** — schema + idempotent backfill: 6,414 users with data, 482,589
  word rows = 482,589 instance rows, `user_saved_word_sync` initialized; second
  run is a no-op.
- **Phase 1** — Flask row API (`/saved-words` GET/PUT/DELETE) + mirror +
  reconciler + sweep, deployed to production.
- **Phases 2–4** — web, mobile, and Classic all read/write saved words through
  Flask → Supabase (**T-switch achieved**).
- **Gap catch-up** — full diff-based reconcile absorbed all adds/deletes made
  by live Nuxt/Classic between backfill and rollout; final verify: word delta 0,
  instance delta 0; Mary PASS (2,186/2,186), Bob PASS (4/4).
- **Live sweep** — (historical) per-minute cron
  (`/saved-words/reconcile-sweep`) absorbed old-bundle writes during rollout;
  sha-skip kept unchanged users cheap. **Removed 2026-08-10.**

**Teardown (2026-08-10, SPEC-039 WS-8)**: the mirror/reconciler/sweep
scaffolding was removed — `routes/saved_words.py` is now row-API only,
`routes/user_data.py` (`GET /user-data`, `POST /user-data/sync`) was deleted,
the reconcile endpoints and lazy reconcile were removed, and
`user_saved_word_sync` + `saved_words_sweep_state` were dropped (backed up as
`*_backup_20260810`). Nuxt/Classic source (`zerotohero-nuxt/store/savedWords.js`)
was verified to use only the row API (`GET`/`PUT /saved-words`,
`DELETE /saved-words/{l2}/{wordId}`) — no Directus blob I/O or `user_data`
PATCH calls remain.

## Supabase Schema

```sql
create table user_saved_words (
  id bigint generated always as identity primary key,
  user_id bigint not null,            -- Directus user id during transition; auth.users id after SPEC-039 5.7 remap
  l2 text not null,                   -- ISO code (ADR-0021 convention)
  word_id text not null,              -- CEDICT, w-hash, llm-…, numeric EDICT/Kengdic
  forms jsonb not null default '[]',
  first_saved_at bigint not null,
  updated_at bigint not null,
  unique (user_id, l2, word_id)
);

create table saved_word_instances (
  id bigint generated always as identity primary key,
  saved_word_id bigint not null references user_saved_words(id) on delete cascade,
  form text not null,
  timestamp bigint not null,
  context jsonb not null,
  dedupe_key text not null,           -- sha1(timestamp|form|context.text)
  unique (saved_word_id, dedupe_key)
);

create table user_saved_word_sync (   -- scaffolding; dropped 2026-08-10 (SPEC-039 WS-8)
  user_id bigint primary key,
  last_classic_blob jsonb,
  blob_sha256 text,
  mirror_pending boolean not null default false,
  last_sync_at timestamptz not null default now()
);

create index on user_saved_words (user_id, l2);
create index on user_saved_words (user_id, updated_at);
```

## Flask API

| Endpoint | Method | Purpose |
|---|---|---|
| `/saved-words?l2=zh` | GET | Rows grouped by L2 into `{ words: SavedLexicalItemStore }` |
| `/saved-words` | PUT | Upsert word: union `forms`, append/merge instance, `first_saved_at` = min, `updated_at` = max |
| `/saved-words/{l2}/{wordId}` | DELETE | Hard-delete word row (instances cascade) |

The internal `/saved-words/reconcile` and `/saved-words/reconcile-sweep`
endpoints were removed 2026-08-10 (SPEC-039 WS-8).

## Write Path

1. Apply the row op to Supabase in one transaction (single-record upsert for
   client PUT; hard delete for client DELETE).

(Historical scaffolding: the write path also rebuilt the canonical Directus
blob and PATCHed `user_data` with `activity_skip=1` until 2026-08-10.)

## Reconciler (scaffolding)

**Removed 2026-08-10 (SPEC-039 WS-8).** Historical behavior retained below for
the record.

Diff `last_classic_blob` → current blob and apply only real changes: appeared →
insert, disappeared → delete, both → merge (union, idempotent), unchanged →
no-op. Then rewrite the blob from canonical Supabase rows and advance the base:
`last_classic_blob` = the classic-written blob, `blob_sha256` = the canonical
blob's sha. Null base = import the whole blob (new users).

- Bulk `execute_values` upserts keep large users fast (O(1) round trips).
- `skip_if_unchanged` compares the current blob sha against `blob_sha256` and
  no-ops (used by the sweep; settings/progress-only activity no longer rewrites
  saved-words blobs).
- Dirty discovery: lazy on `GET /saved-words` (sha compare) + per-minute cron
  sweep via Directus activity (`action_on`), with checksum fallback if activity
  is truncated.

## Backfill & Catch-Up Tooling

`zerotohero-python-server/tmp/supabase-saved-words-migrate.py` (`python3.10` +
psycopg2) — idempotent, per-user checksum skipping:

- `--source mysql` (default; streaming, ID-chunked) or `--source api`.
- `--verify` — global count delta + Mary/Bob word-set diff.
- `--reconcile [--users ...]` — the diff-based gap catch-up (adds AND deletes;
  never resets the diff base).
- `--limit`, `--reset` for smoke runs / clean rebuilds.

## Conflict Semantics

| Case | Behavior |
|---|---|
| Old Nuxt/Classic bundle (stale pre-rollout browser bundle) PATCHes the blob (rollout window) | Historical (scaffolding removed 2026-08-10): old→new diff treated unchanged words as no-op; only real adds/deletes applied |
| Old Nuxt/Classic re-adds a word after a web delete | Historical (scaffolding removed 2026-08-10): treated as a Classic add |
| Web/mobile offline | Per-op queue with `updated_at`; server LWW; instance union prevents loss on concurrent adds |
| Duplicate instances | `dedupe_key = sha1(timestamp\|form\|context.text)` |
| Mirror (Directus) failure | Historical (scaffolding removed 2026-08-10): Supabase was authoritative; `mirror_pending` retried |
| Reconcile with null `last_classic_blob` | Historical (scaffolding removed 2026-08-10): imported the whole blob |
| Re-save of an existing word | Union merge in `upsert_word`; dates min/max; no instance loss |

## Success Criteria (met)

1. A word added on any app appears on all apps.
2. A word deleted on any app disappears everywhere (≤ one sweep interval for
   Nuxt/Classic-originated changes during rollout).
3. No full-blob `saved_words` sync calls remain in web/mobile/Classic source.
4. Backfill + reconcile idempotent, verified delta 0 against the source.
5. Zero planned downtime; rollback by revert (no feature flags).

## Out of Scope → SPEC-039

The rest of the Directus → Supabase migration: remaining user-data columns
(progress/SRS/settings/phrases), watch history/likes/playlists, notes,
subscriptions/payments, auth cutover + user-id remap, content read-path
cutover, Classic Directus consolidation, scaffolding teardown, and
decommission. Video content data migration (already loaded) → SPEC-038.
