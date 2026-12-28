# SPEC-158 — Saved Words Filtering and Loading Performance

## Metadata

- **Spec ID**: SPEC-158
- **Feature**: Exact saved-entry metadata filters, pagination, and lightweight metadata-first loading
- **Status**: local correctness baseline implemented (included in internal TestFlight build 76 source); performance audit complete; proposed metadata index pending design approval, implementation and release verification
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
SPEC-034 (commit c0c59f98c). It does not change code, data, migrations or
deployment status. The proposed metadata index is **not implemented** by
this documentation move. Define the exact API/storage/version contract and
obtain owner approval before that architecture is implemented.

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

| Work item | Status as of this specification move | Remaining work |
| --- | --- | --- |
| Exact POS/level filters, Unknown vs unavailable, text/date intersection, bounded scanning, and paging/reset/cancellation | **Implemented** in web/native correctness baseline, commit `04f577bce`; internal TestFlight build 76 source includes that commit. | Preserve these behaviors with the new index; no need to reimplement the correctness fix. |
| Current metadata path audit, separate from rich card hydration | **Complete.** Audit commit `c0c59f98c`; 4,000-row synthetic and local SQL-only payload measurements in §3; 22 focused baseline tests passed. | Record physical-device and end-to-end network baselines, not yet measured. |
| POS metadata without full definitions | **Not implemented.** Current metadata lookup transports full entries then discards display payload; current native path parses full entry JSON. | Design/implement a bounded exact-entry projection through Flask or local SQLite that yields POS without rich definition hydration. |
| Level metadata loading independent of POS/full definitions | **Not implemented.** Level enrichment currently follows entry construction on web and offline dictionary lookup on native. | Design/implement a minimal versioned level query/sidecar projection; retain canonical curriculum priority, band/ladder and eligibility logic. Measure its cost separately from POS and card hydration. |
| Compact metadata index and cold/warm population | **Proposed, not implemented.** | Obtain approval for the API/cache choice and contract (§4), then implement scoped derived index, version invalidation, bounded reconciliation, progress and pagination before card hydration. |
| New-index performance, correctness and parity acceptance suite | **Pending.** Existing tests prove baseline only, not proposed index. | Execute all §4 acceptance gates: 4,000 and 50,000-word fixtures, sparse/empty searches, multi-filter and legacy/offline edge cases, request and payload budgets, no invisible rich-card or paid enrichment. |
| Physical web/mobile verification and release | **Pending for the proposed index.** | Measure actual device, network, memory and scroll behavior, verify identical results across platforms, then release only after approval. This document neither demonstrates nor authorizes a production rollout. Internal build 76 ancestry does not establish web/public-store release state. |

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

**Status: proposed for owner review, not implemented.** The performance audit
in §3 confirms that the 16-record sequential correctness scan in build 76 is slow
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

## 5. Documentation and release boundary

The December 27 audit is preserved unchanged in substance from ARCH-014 / SPEC-034. This spec is the governing source for any future filtering or metadata-loading change. Actual implementation and physical-device validation require a separate docs-first change item and release approval.
