# SPEC-158 — Saved Words Filtering and Loading Performance

## Metadata

- **Spec ID**: SPEC-158
- **Feature**: Exact saved-entry metadata filters, pagination, and lightweight metadata-first loading
- **Status**: local metadata-index implementation and synthetic + physical route verification complete; performance targets partially met; Flask metadata endpoints live, public client rollout pending
- **Created**: 2026-12-27
- **ROADMAP Phase**: Phase 4: Dictionary
- **Related**: [ARCH-014 — Saved Words data flow](../arch/014-saved-words-data-flow.md), [SPEC-034 — Row-level storage and snapshots](034-saved-words-supabase-migration.md), [SPEC-124 — Vocabulary level bands](124-word-frequency-bands.md), [SPEC-126 — Word List](126-word-list.md), [SPEC-137 — Offline vocabulary levels](137-offline-word-frequency-bands.md), [SPEC-149 — Search and filter fields](149-consistent-search-fields.md), [SPEC-153 — Navigable saved-word contexts](153-saved-word-context-sources.md).

## 1. Scope and governing decisions

Saved Words should filter the full saved-word roster by part of speech, word
proficiency level, date and text without waiting for every card's definition
to load. Filters must be exact, consistent across web and native, and fast
even for a rarely occurring POS (e.g. Determiner) or zero matches. A user
should never have to keep scrolling an empty list to find a matching word.
Keep the existing first-save date, ordering, account/L2 scoping, sync,
offline behavior, and absence-versus-unresolved distinctions.

This spec consolidates the owner-approved filtering correctness baseline and
the December 27 performance audit originally recorded in ARCH-014 and
SPEC-034 (commit c0c59f98c). The original documentation move did not change code, data or release state.
The owner subsequently approved the local-first design on 2026-12-27;
local implementation now follows the contract in §4. No production release or database
migration is authorized by this decision.

| Governing document | Verdict / scope |
| --- | --- |
| ARCH-014, §4 Retrieve — Sorting, Filtering, Word ID Resolution | Consistent. The architecture describes the existing roster and display/hydration paths; this spec governs selection semantics, audit and performance targets. |
| SPEC-034, row-level migration and durable AI snapshot | Consistent. Preserve authoritative saved rows, exact identity, snapshot-only AI metadata, tombstones and sync; no inferred level writes or new source of truth. |
| SPEC-124, serving vocabulary bands/ladder and eligibility | Consistent. Use existing canonical level evidence and classification rules without creating new levels or inventing Unknown values. |
| SPEC-126, Word List minimal loading; SPEC-137, separately versioned offline sidecar | Consistent. Reuse minimal metadata projections and installed exact-ID/versioned lookup where suitable without downloading an unrelated full dictionary. |
| SPEC-149, shared search field | Consistent. Preserve existing search/clear semantics and web/native visual parity. |
| SPEC-153, navigable saved-word contexts | Separate concern. Source identity, attribution, resource navigation and context cards remain governed by SPEC-153; filtering does not need rich context/source thumbnail hydration or change occurrence identity. |

**Non-goals:** modifying saved-word definitions, source/context canonicalization,
review grading or scheduling, changing dictionary vocabulary-level semantics,
changing ownership/sync/row identity, adding paid LLM/translation requests to
classify metadata, or introducing a separate Chrome extension filter surface.
Extension-originated saves retain existing roster, metadata and sync semantics.

### Status and remaining work

| Work item | Implemented / verified locally | Remaining work |
| --- | --- | --- |
| Exact POS/level filters, Unknown vs unavailable, text/date intersection, paging/reset/cancellation | Correctness baseline `04f577bce` in internal build 76 source; current index preserves this and normalizes actual short Spanish `det` tags. | Public release verification. |
| Original metadata path audit | Complete, commit `c0c59f98c`, retained in §3. | Do not compare modeled network RTT with measured current UI latency as if identical tests. |
| POS and level metadata without rich card hydration | Flask exact-ID projection `3ec7641`; native installed dictionary/sidecar projection `e10072646`. Independent field availability; level eligibility and canonical scales preserved. | Physical read-only installed-dictionary projection verified in follow-up; full Offline Mode UI parity and production per-path timings remain separate. |
| Compact metadata index and background population | Shared coordinator + IndexedDB/native SQLite, scoped exact-ID/version, bounded 512×2, owner/logout cleanup, no new Supabase schema, progress and first-page-before-full-completion. | Verify production version/rollout. Subsequent authorized account-level QA confirmed native durable restore across physical app restart without exposing learner records. |
| Performance, completeness and parity acceptance | 4,000-row real local dictionary fixture on Brave and physical iPad 10, warm/exhaustion, 50,000-row warm synthetic stress, targeted tests. | Cold sparse Brave and some device/render measurements above aspirational p95 thresholds. Real deployed network and memory measurements/p95 not established. |
| Release | Local commits only; no feature deployment or app-store release. | Explicit owner release approval and post-release smoke checks. |

## 2. Existing owner-approved filter semantics (2026-12-27)

On web and native, the same selected criteria intersect with the existing
text search and date range. Full details in the current page contract:

| Operation | Behavior |
| --- | --- |
| **Metadata filters** | A trailing sliders dialog filters by dictionary part of speech, normalized proficiency level and first-save date (today, earlier, last 7/30 days); filters combine with text search and retain newest-first order. Use exact saved-entry snapshots or existing lazy enrichment; when a level or part of speech is selected, scan saved records in bounded batches on demand, using exact cached/offline dictionary entries plus the existing SQL-only lookup-batch endpoint (no rich lookup, translation or AI fallback). Positive level and part-of-speech filters show only verified matches. **Unknown** in either selector means an exact resolved entry has no assigned displayable proficiency level or part of speech, respectively, not merely that its card has not mounted or an entry is missing. Unresolved records are excluded from metadata-filter results and reported separately. A date-only filter retains rows with unavailable dates and a localized notice. Reset clears metadata criteria and resets the matching-page window. |
| **Text filter** | Case-insensitive forms, occurrences and existing context text/title; use the existing roster (no dictionary lookup). |
| **Sort/date grouping** | Default newest first, using first-save date and the existing local calendar boundary for Today and Earlier. Preserve alphabetical sorting where selected. |

Level and part-of-speech filtering (owner-approved 2026-12-27) pages the full saved-word roster after text/date criteria; all selected metadata criteria must match the same exact entry, in newest-first order. Scan up to 16 records (at most 32 exact head-form queries) at a time, stopping once 48 matching rows are known, or the roster is exhausted; continue to the next 48 matches on web scroll sentinel/mobile list end or explicit Load More. Sparse matches beyond the first batch must be discoverable without scrolling an empty list. While scanning, show loading rather than a false empty state. Cancel stale scans on query/filter/language change, preserve successful metadata in page-session scope and stop a failing batch with an explicit retry (never fan out to per-word requests). Counts on filtered groups describe loaded matches; they are not claims about the unscanned tail. SQL misses or legacy IDs that cannot be verified remain unavailable, never fabricated Unknown results. Native uses bounded exact-ID SQLite batches first where a downloaded dictionary is available and honors Offline Mode. A new API, background full-dictionary scan, or persisted inferred level is not required.

**True absence versus unresolved:** the Unknown option in either Level or
Part of Speech is a factual result from a verified exact entry with no
assigned displayed metadata. Not loaded, stale, missing, failed or an
ambiguous legacy entry is unavailable, not Unknown. An exact determiner
filter must not match a homograph by headword alone. The same exact record
must satisfy every selected metadata criterion. The date-only filter retains
records with unavailable dates and an explicit localized notice. Full-card
hydration and independently resolving POS/level metadata are distinct costs;
report them separately in the audit and acceptance tests.

Current strict bounded scan is the correctness baseline. Existing rich
card hydration, SRS badge/count and context-source behavior remain separate.
The account-menu Saved Words count is independent of filtering/pagination and
counts the first-saved-today records in the hydrated roster (SPEC-040); it
never requires metadata or definition hydration.

## 3. Performance audit: metadata before card hydration (2026-12-27)

The local correctness baseline (included in internal build 76 source) fixes correctness, not cold-filter latency. The current shared
`projectSavedWordFilterPage` starts at the beginning of the roster after every
16-candidate batch, stopping at 48 verified matches or exhaustion. The web and
native `useSavedWordFilterScan` hooks serially resolve a pending batch and
retain results in page-session state. This avoids mounting nonmatching cards and
paid requests, but a selective or empty filter still reads nearly the entire
roster. Warm in-session scans are fast; leaving the page loses the scan state.
Date and text filtering can already use the roster without dictionary calls.

**Definition and level path:** ordinary saved records carry ID, forms, first-save
date and contexts, not POS/levels. The durable `entrySnapshot` is specifically
for exact original AI entries (SPEC-034); do not turn it into a full ordinary
dictionary snapshot. Web uses resolved exact entries, an AI snapshot, and
the shared dictionary cache before invoking
`packages/utils/src/saved-word-filter-metadata.ts`. Its fallback uses
`/dictionary/lookup-batch`, up to two head aliases per exact saved ID. The backend
returns full English entries, including definitions, pronunciation, homographs
and levels; the helper discards everything except POS/levels. Visible matching
cards then independently use `SavedWordEntryCard` and the capped rich entry
queue to fetch display definitions (including L1-specific enrichment). This
can load an ordinary entry twice; the batch deliberately does not warm the rich
card cache or call LLMs.

For Spanish, WiktionaryLoader.batch_lookup selects full rows;
`_build_entry` generates the entry, then `_enrich_entry` derives levels from
the SPEC-124 serving band/ladder (or appropriate curriculum/legacy frequency
source). The vocabulary eligibility gate uses POS, head and definition
classification; removing definition *transport* is safe, but skipping that
gate would change level semantics. Canonical curriculum levels take priority,
and a banded language's deliberately unclassified tail stays unclassified.
The web badge consumes the returned levels; there is no separate per-card
web level HTTP request in this path. On native, `getOfflineEntriesById`
selects and parses full `entry_json`, then `applyOfflineBands` reads
`band_entry` by exact ID and `band_word` by head where appropriate
(SPEC-137); visible-card `refreshEntry` separately retrieves/decorates the
entry. This confirms the apparent definition-then-level sequence on native.
An older or missing sidecar is not evidence that a word has no level.
HSK and other curriculum values must be normalized consistently with the
badge's scale/value mapping; local Chinese samples had numeric curriculum
levels, but the format also permits scale/value without numeric.

**Measured evidence (Mac mini, no owner data/AI/production):** a synthetic
4,000-record Spanish roster exercised the actual shared page projection and
batch helper using a mocked fetch (one exact synthetic dictionary entry per
candidate, short illustrative definitions, no artificial wait). All other
entries are nouns; the sparse case places a determiner every 50th record.
The two sections below are cumulative through the requested page, not
additional calls.

| Scenario | Confirmed matches | Unique inspected | Metadata reads | Sequential batches | Request + response bytes (raw) | Full entry objects returned |
|---|---:|---:|---:|---:|---:|---:|
| 2% determiner, first 48 | 48 | 2,400 | 183,600 | 150 | 79,740 + 1,168,818 | 2,400 |
| 2% determiner, next page / exhaustion | 80 | 4,000 | 508,400 | 250 | 133,640 + 1,949,510 | 4,000 |
| Zero matches, exhaustion | 0 | 4,000 | 506,000 | 250 | 133,640 + 1,949,030 | 4,000 |

Measured fixture CPU/mocked fetch time was about 60 ms for first sparse page,
54 ms additional to exhaust and 89 ms for zero matches; **not end-to-end
network/UI latency**. With an illustrative 80 ms sequential round-trip alone,
150 batches cost 12 s and 250 cost 20 s, excluding real SQL, scheduling
and rendering. Warm same-session first page took 0.62 ms and empty scan
0.42 ms, zero requests. A simple prebuilt compact JSON roster projection
(ID, date, POS, level objects) was about 544 KB raw for 4,000 entries, filtered
in 0.18–0.19 ms with no network or definition materialization. This is an
illustrative in-memory index baseline, not a shipped implementation; an
indexed local store or compact encoding should be measured separately.

A real **local** SQL-only Spanish batch of 16 public determiner-like headwords
returned 23 entries (27 definitions, 16 entries with levels), 495 request bytes,
21,925 response bytes, 47.8 ms first request and 16.8–19.1 ms subsequent four
requests (median 17.5 ms). Projecting the same response to entry IDs/POS/levels
was 2,915 raw bytes (86.7% smaller), before any compression. This measures
actual payload overhead; it is not a benchmark of a new endpoint or production
network. The synthetic full entry counts describe metadata lookup payloads,
not mounted or richly hydrated UI cards. The existing 22 focused tests passed
again (including filter switches/cancellation, sparse matches, scroll and
reset). Physical device/network timings and full-card hydration timing were not
measured in this audit.

## 4. Proposed Saved Words metadata index (2026-12-27)

**Status: owner-approved local-first implementation (2026-12-27), locally implemented and tested.** The performance audit
in §3 confirms that the 16-record sequential correctness scan in build 76 is slow
for sparse Spanish Determiner and zero-match filters. Preserve its strict
Unknown semantics and existing row-sync contract while removing full-card
hydration from metadata selection. The owner approved the additive metadata endpoint and local derived storage,
not a migration or production rollout.

### Recommended architecture

1. **Separate roster, filter metadata, and display content.** Keep existing
   saved-word identity, forms, first-save date, text/context, sync/tombstone,
   SRS and sorting logic authoritative. Build a lightweight owner/account
   (including anonymous namespace), exact L2 and saved-ID scoped projection
   containing only ID, normalized POS, proficiency levels
   (scale/value/numeric, curriculum/provisional source), exact resolution
   state and dataset versions; first-save date is read directly from the
   authoritative roster rather than duplicated into the index. POS/level state explicitly distinguishes
   not-yet-loaded, resolved with assigned values, resolved with no applicable
   value, and unavailable/stale/error. If the same exact entry lacks POS or
   level it belongs under the corresponding Unknown filter; unavailable
   metadata never does. Date-only behavior remains as in §2.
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

### Approved contract and cache boundary

Owner selected the local-first design instead of a server-side per-owner
materialized index. No Supabase schema/backfill or extra authoritative user
records. A versioned lightweight projection remains separate from rich-entry
caches: **POS availability and level availability are independent**. An exact
entry may have verified POS while an outdated or missing level sidecar cannot
verify levels; the POS filter can still use it, but a level filter (including
Unknown) excludes the unresolved level. Missing fields on a confirmed
available exact metadata projection mean genuinely unassigned, not absent
query results.

- Flask `GET /dictionary/saved-word-metadata-version?l2=…` returns an opaque
  current dictionary/band/normalization version. `POST /dictionary/saved-word-metadata`
  accepts one L2, at most 512 exact saved IDs with up to two bounded head
  aliases each, optional version; returns `{version,results}` mapping the
  requested IDs to minimal POS/level metadata or explicit null (unresolved).
  Include no definitions, translations, context text, user IDs or rich
  content. Old servers without the route may use the original bounded
  16-ID SQL-only fallback; never route to AI or per-word retry.
- Validate remote version when entering the page; coalesce short-lived
  version checks within a session (60-second token cache; long-lived mounted
  page rechecks every five minutes). A warm filter against an already
  validated index requires zero metadata batches. Cache only resolved
  metadata by owner (or anonymous device namespace), exact L2, version and
  saved ID, independent of display L1. On native combine installed dictionary
  and sidecar validation with remote version where available. Offline use
  matching installed metadata; do not treat an unverified old remote
  version as current. An absent version endpoint keeps the existing session
  fallback but does not certify durable entries.
- Web IndexedDB and native app-local SQLite hold the compact derived index
  only. Do not persist reportable missing/failed/unresolved lookups; retry
  them on the next demand/version. Reconcile live roster IDs, prune removed
  IDs, account-switch/logout/clear-all purge or scope invalidation. Cap
  web persisted data to the supported 50,000-row stress roster per language;
  native SQLite rows remain proportional to the current saved roster;
  unavailable local storage uses session memory safely.
- Backfill bounded chunks of up to 512 candidates, at most two concurrent
  requests, low priority unfiltered, prioritize currently selected text/date
  candidates. Do not block unfiltered card rendering. While selecting
  metadata, avoid mounting partial out-of-order matching pages: hold the
  completed prefix or loading state until each requested page is verified.
  Publish progress/unavailable counts separately, reset page on filter or
  owner/L2 changes, reconcile roster changes, and never classify unresolved
  as Unknown. While unfiltered, retain completed chunks in memory/durable
  storage and publish after background completion, avoiding eight full-list
  rerenders. A warm selection immediately reads completed chunks.
  Seed exact saved AI snapshots; ordinary unversioned rich caches are not
  allowed to certify current metadata across dataset changes. The legacy
  fallback can reuse its already-exact cache hits as before.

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

## 5. Local implementation and verification (2026-12-27)

Backend committed `3ec764185b92437ba0f8c0ae2f50b88a8431b689`; native projection
and SQLite adapter committed `e100726466f81af20ee15460850ba2a56123e578`.
The shared coordinator and page integrations implement the approved contract
without a server-side user-data migration. The SQL query plan uses the exact
dictionary composite primary-key index (language, ID); the opaque version is
based on current dictionary/band input tokens.

**Local synthetic and physical evidence (no real learner records):**

| Test | Observed result |
| --- | --- |
| Backend public Spanish dictionary projection, 4,000 exact entries | Eight calls of up to 512; ~1.84 s sequential local SQL/projection time; 408 KB raw for the public sample. No full definitions returned. |
| Shared mock-transport coordinator, 4,000, 2% sparse | First 48 and exhaustion to 80 correct; eight requests, maximum two in flight; ~66 ms cold+exhaustion mock and ~56 ms warm reopen, **not** network or physical UI measurement. Warm reopen zero metadata batches, including initial auth hydration. |
| 50,000-row warm compact projection stress | First 48 sparse plus confirmed-zero exhaustive scan ~11–13 ms p95 across ten local runs; no metadata network or card hydration. |
| Physical iPad 10, actual native Saved Words screen, public Spanish fixture | Cold initial selected Conjunction: first complete 48 in 1.496 s (2,560 candidates classified); full 4,000 in 2.069 s, eight calls. Warm continuation 48→80 with zero additional requests. Warm Determiner 37 in 329 ms, confirmed-zero Verb in 101 ms, independent CEFR B1 level 6 in 369 ms: zero additional calls. Previous cold unfiltered full background 4.164 s; different UI starting conditions, not a direct speedup measurement. |
| Real Brave on Mac mini, actual Saved Words route, isolated anonymous fixture | Cold sparse Conjunction displayed first 48 in 3.436 s including interaction/poll; continuation to 80 ~940 ms. Cold confirmed-zero over 4,000: 1.990 s selection→DOM. Eight actual SQL-only metadata requests, 572,878 raw response bytes (29,020 encoded wire bytes). |
| Brave warm and durable reopen | Settled warm Determiner 37: 35 ms selection→DOM; zero metadata requests, six visible rich calls all matching. Durable reload warm 146 ms; 4,000 IndexedDB rows, zero metadata batches. Interaction/poll timings on earlier warm transition were 316 ms (Determiner), 226 ms (zero Particle), so not all UI paths achieve 100 ms. |

Physical fixtures used actual route/screen with synthetic roster IDs sourced
from the public local Spanish dictionary; the iPad fixture isolated its
in-memory index from the actual account's SQLite and made rich-card refresh
a bounded no-op. The native SQLite version/ownership/pruning and offline
partial-metadata path were tested with targeted fixtures; do not equate
those with actual installed-dictionary/device persistence verification.
Brave used a temporary isolated local profile and allowed local SQL-only
metadata and exact English card fetches; no actual learner data, paid AI or
external requests. Initial unfiltered visible-card queues can drain during
filter changes: those existing requests are not metadata classification,
and unmounted cards ignore their result. A controlled settled warm filter
proved no new nonmatching rich retrieval. Any production rollout requires
separate approval.

The <2 s cold and <100 ms warm gates are aspirational p95 end-to-end targets
on a defined 80 ms RTT link. Local iPad first page and Brave zero match
approached/met the single-measurement cold threshold; Brave sparse first
page and some warm rendered UI measurements did not. Indexed SQL, bounded
transport and compact metadata remove the earlier 150–250-request cascade,
but actual card composition, browser dev rendering, the remaining four
bounded HTTP rounds and persistence incur measurable cost. Warm pure
selection is fast; full device/network/memory p95 and potential additional
render/virtualization refinement remain release follow-up. Do not infer
production latency improvements from different starting conditions or
modeled RTT alone.

### Follow-up: cold lookup CPU profiling (2026-12-27)

Before altering database structure or batch concurrency, profile the read-only
4,000-public-ID metadata path. The measured run (Python profiler enabled)
took 2.91 s; 2.334 s was spent repeatedly scanning the static ISO-639
catalogue to normalize Wiktionary three-letter language codes to frequency
dataset codes (7,475 lookups). Indexed SQLite row retrieval accounted for
0.325 s. This is CPU work shared by the existing rich and minimal level
paths, not a new SQL-index deficiency or reason to increase load.

The frequency code resolver may memoize successful ISO-639-3 mapping
results process-locally with a bounded 256-entry LRU. Catalogue data already
has process-lifetime semantics; no user data, dictionary entries, POS/level
results, frequency scores or sidecar version are cached by this optimization.
Keep the existing two-letter and Norwegian alias behavior, and do not
memoize exceptions from temporary catalogue access. Recheck exact metadata,
level eligibility and curriculum parity with the focused tests. Compare
same-process-shape public fixture timing before and after; report live UI
latency separately.

Implemented bounded mapping cache: identical profiled public fixture changed
from **2.9109 s to 0.5003 s** (~83% lower elapsed), with 7,474 cache hits and
one miss. `_enrich_entry` cumulative time dropped from 2.403 s to 0.041 s;
indexed row retrieval remained about 0.31 s. In a separate same-process
unprofiled comparison after warming static band and OS data, uncached versus
cached mapping took **1,786.7 ms versus 48.8 ms** for 4,000 exact IDs, with an
identical aggregate metadata digest. These are local public dictionary
benchmark measurements, not live network latency. The optimized metadata-only loopback HTTP service served the same 4,000
public IDs in **314.1 ms wall** using eight requests with maximum two in
flight (408,173 raw response bytes). First two cold batches were ~179 ms,
subsequent batches ~30–52 ms. This service was isolated from the normal
local Flask pilot; it did not serve account, rich lookup or mutation routes.
All 44 focused backend regressions passed (including existing ISO mapping cases); no new privileges, database
writes or deployment. Backend optimization commit `5437780`.

### Follow-up: owner-authorized signed-in verification (local, read-only)

The subsequent check used the actual same signed-in roster on real Brave and
physical iPad 10. Only derived metadata and aggregate technical timings were
inspected; no private words, exact personal roster counts, account identifiers
or content are recorded here. Temporary local safeguards prevented rich-card
paid retrieval and user-data writes; the normal signed-in account identity
was retained. These are single local observations, not production p95.

- Brave, isolated local QA origin with read-only actual roster hydration:
  confirmed exact POS, level, genuine Unknown, and date filtering. Warm
  selections took 10–41 ms to DOM, with no metadata batches. A normal reload
  rehydrated the roster and validated the metadata version; IndexedDB
  restored all classifications with zero metadata batches and the same
  result (15 ms warmed selection).
- Same actual roster through a separate temporary in-memory optimized
  metadata-only endpoint: same exact matches and availability. Two concurrent
  HTTP requests completed in 104/26 ms in one run, or 135/48 ms on repeat,
  versus 231/229 ms in the original local baseline. Complete classification
  was published 182 ms from the first batch start on the optimized repeat.
  Navigation-to-complete was 2.333 s including account/roster hydration, not
  solely classification. Do not compare compressed and uncompressed
  endpoint byte counts as identical transport conditions.
- Physical iPad 10, actual owner-scoped SQLite index: the warm index restored
  complete metadata with zero HTTP classification calls; index read 612 ms
  and whole screen classification ~1.96 s including source/version
  validation. After normal app relaunch (same signed-in account, no logout),
  the fresh JS process read the persisted SQLite index in 571 ms; complete
  classification ~2.089 s with zero metadata calls. The same confirmed
  positive POS result appeared before and after restart; native committed
  screen-selection times 348/384 ms reflect UI transaction/rendering, not
  metadata fetch. Sync status remained Synced.
- Physical installed dictionary/sidecar read-only projection of the same
  roster: two bounded local SQLite batches in 2.057 s; all exact dictionary
  matches independently confirmed both POS and level. No HTTP, cache writes
  or global Offline Mode setting changes. The direct probe excludes
  separately persisted AI snapshots, so its POS match count is not a claim
  of complete offline-route parity with the online result; the actual screen
  also seeds those snapshots. The online derived cache was left intact.
- No actual saved-word changes, review ratings, rich AI calls, production
  migrations or global role/service changes were performed. Temporary web QA
  source and isolated server, and optimized metadata-only loopback service,
  were removed/stopped; the existing local pilot and regular Brave tabs
  remained untouched. The browser's isolated origin was not wholesale
  cleared because unrelated pre-existing origin storage could not be ruled
  out. Native verification restored the normal screen and source afterward.

## 6. Documentation and release boundary

The December 27 audit is preserved unchanged in substance from ARCH-014 / SPEC-034. This spec is the governing source for any future filtering or metadata-loading change. The implementation and local physical validation are recorded above. Production rollout remains separate and requires release approval.


### Backend rollout (2026-12-28 UTC)

The owner authorized the latest Flask revision for TestFlight 3.36.1 (77).
The isolated production deployment `5437780` includes the exact SQL-only
metadata endpoint and static normalization optimization. Both metadata
version and bounded missing-candidate projection returned HTTP 200 on the
live origin; existing autocomplete and protected feedback/settings routes
passed smoke tests. No user records were modified and no public client
release was made.
