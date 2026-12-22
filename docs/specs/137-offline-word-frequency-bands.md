# SPEC-137: Offline Word Frequency Bands — Versioned Band Sidecar for Downloaded Dictionaries

## Metadata

- **Spec ID**: SPEC-137
- **Feature**: Versioned, independently refreshable word-frequency band data for on-device
  dictionaries, so offline badges and the offline Word List show the current levels without
  re-downloading the dictionary payload
- **Status**: in-progress (P0–P5 implemented 2026-12-10; on-device verification and release pending)
- **Created**: 2026-12-10
- **Last Updated**: 2026-12-10 (rev. 3 — HSK offline Word List is **required**, not optional: Chinese
  learners are the largest user base and `zh`/`lzh` are the only languages whose Word List would not
  work offline; adds the HSK roster tables to the sidecar. Rev. 2 added the build-provenance review,
  the version-tracked serving band artifact, and the evaluated alternative of baking bands into
  `dictionaries.db`)
- **ROADMAP Phase**: Phase 4: Dictionary (offline follow-up)
- **Amends**: the offline clauses of [SPEC-124](124-word-frequency-bands.md) (`§States and
  provenance`, `§Production rollout`), [SPEC-013](013-mobile-offline-dictionary.md) (derived level
  data) and a note in [ADR-0031](../adr/0031-full-offline-dictionary-downloads.md)
- **See also**:
  - [SPEC-124 — Word Frequency Bands](124-word-frequency-bands.md) — source of the band data
  - [SPEC-013 — Mobile Offline Dictionary](013-mobile-offline-dictionary.md) — download and lookup architecture
  - [SPEC-126 — Word List](126-word-list.md) — the list this spec also makes available offline
  - [ADR-0031 — Full Offline Dictionary Downloads](../adr/0031-full-offline-dictionary-downloads.md)
  - [SPEC-018 — Local Tokenization (Mobile)](018-local-tokenization-mobile.md) — the existing
    independently versioned sidecar precedent (`lemma_meta`, `/lemmatization/export`)
  - [SPEC-037 — Two-tier Remote Cache](037-two-tier-remote-cache-offload.md) — where the
    sidecar build is cached

## Overview

SPEC-124 changed how the server derives a word's level: a register-aware frequency band read from
`data/word_frequency.db` at serve time. The download payload (`GET /dictionary/download`) is built by
the same enrichment path, so a downloaded dictionary contains a **correct badge at export time** — and
then never changes.

That is not the same thing as a *current* badge. The dictionary payload is cached on the server by
`dictionaries.db` mtime + `_DICT_EXPORT_VERSION` and is replaced on the device only when the user
re-downloads it. Band data changes most releases and the dictionary payload almost never does, so the
two update on completely different clocks. The review on 2026-12-10 measured the gap in production:

- The French export served on 2026-12-10 was built **2026-12-04 03:14** — before the first SPEC-124
  `P9` rollout. Sampled 120 French words that carry a badge in that export: **87 (73 %) showed a
  different band online, 28 (23 %) showed no badge online (vocabulary/inflection filter), 5 (4 %)
  matched.** `cuillère` was **B1 in the download and B2 online**; SPEC-124 documents B2.
- The Word List has no offline path at all: it is a server-side index over `word_band`, so it fails
  with a network error.

This spec replaces "the download is the band data" with "the download and the band data are separate
artifacts". The dictionary payload stays the durable, expensive file (17–46 MB gzip); the band data
becomes a small, per-language, independently versioned **band sidecar** (tens of thousands of rows,
well under 1 MB gzip) that is refreshed on its own schedule. Offline lookup remains **offline-first**
(no change to the tier order in [SPEC-013](013-mobile-offline-dictionary.md)); the sidecar is overlaid
on the offline entry before it is rendered.

The same artifact also carries the **HSK syllabus rosters** for `zh` and `lzh` (about 0.3 MB gzip extra),
because the Word List is roster-based for those languages and Chinese learners are the largest user
base. Without that, the flagship language pair would be the one where the offline Word List — the
browse-by-level study surface — does not work, while nine smaller CEFR languages do.

## Goals

1. A downloaded dictionary shows the **same CEFR badge as the online app** for the same word, without
   re-downloading the dictionary.
2. A frequency reband (`SERVING_LADDER` change, recalibration, backfill, Zipf map change) propagates
   to devices as a **sub-1 MB refresh**, not a 17–46 MB re-download.
3. The **Word List works offline** for banded CEFR languages **and for HSK languages (`zh`, `lzh`)**,
   using the same sidecar, with the same filters, facets, ordering and paging semantics as SPEC-126.
4. **HSK offline is required, not optional.** Chinese learners are the largest user base, and `zh`/`lzh`
   are the only Word List languages whose data is a syllabus roster rather than a frequency band. If
   HSK were left out, the flagship language pair would be the one where the "download a dictionary and
   use the app offline" promise visibly fails: the Chinese dictionary, reader and popup would work
   offline, but Study → Word List — the browse-by-level surface HSK learners actually study from —
   would be unavailable. Shipping offline support for nine CEFR languages while the tenth and largest
   is missing is not an acceptable state.
5. Users can see that offline data is stale and refresh it in one tap; the app never silently keeps
   an old badge as if it were current.
6. No change to the online contract, the dictionary payload shape, or the offline-first lookup order.

## Non-goals

- Changing how online badges are computed (SPEC-124 owns that).
- Replacing curriculum levels (HSK, Open Russian): those come from the dictionary rows and are
  version-stable; only frequency-derived levels are overlaid.
- Background downloading of full dictionaries (explicitly rejected in ADR-0031 and SPEC-013 §Open
  Questions).
- Solving non-English offline definitions (SPEC-013 §L1≠en behaviour).
- Authoring or changing the HSK syllabi: `data/dictionaries/hsk_3.0_2025.csv` and `hsk_2010.csv` are the
  authoritative, already-tracked rosters; this spec only ships them to the device.

## Decisions

| # | Decision | Date |
|---|---|---|
| D1 | **Offline-first lookup stays.** The offline tier remains ahead of the online tier in `DictionaryContext.doSearch`, the popup and the entry page. The fix is to make offline data current, not to prefer online. | 2026-12-10 |
| D2 | **Band authority is the sidecar, not `entry_json`.** For a language with bands, the `levels` / `frequencyLevel` / `levelBasis` baked into the downloaded entry are informational only. Clients that support this spec ignore them and overlay the sidecar. | 2026-12-10 |
| D3 | **The sidecar is a separate artifact and a separate endpoint**, not a field on `/dictionary/download` and not a second full export. | 2026-12-10 |
| D4 | **A reband does not invalidate the dictionary payload.** `_DICT_EXPORT_VERSION` is not bumped for band changes, and the export cache key intentionally does not include `word_frequency.db`. The sidecar cache key does. | 2026-12-10 |
| D5 | **Sidecar versions are opaque equality tokens**, computed by the server from the inputs that can change a band. Clients compare equality; they never order versions. | 2026-12-10 |
| D6 | **Curriculum levels win**, exactly as online: `levelBasis === "curriculum"` entries are never overlaid. | 2026-12-10 |
| D7 | **Word List offline ships in the same spec**, reusing the sidecar (Phases 4–5), after the badge overlay (Phase 2). Both CEFR and HSK lists are in scope. | 2026-12-10 |
| D8 | **Do not bake band data into `dictionaries.db`.** The dictionary DB and the band data stay separately built and separately versioned; the reasons are in §Alternative considered below. | 2026-12-10 |
| D9 | **Version-track the pruned serving band table.** Commit per-language CSVs of the population that serving, the Word List and the sidecar actually consume, and derive `band_version` from their content hash. This is what makes the band DB and the sidecar reproducible from a clean clone. | 2026-12-10 |
| D10 | **HSK offline is required and uses the same sidecar mechanism.** The roster rows are added to the `zh`/`lzh` sidecar, built by reusing `build_hsk_index` from the already-tracked syllabus CSVs. A bundled app asset is rejected (a roster update would need an app release) and deriving the list from `cedict.level` is rejected (SPEC-126 decision 2: it duplicates homographs/variants and disagrees with the roster). | 2026-12-10 |

## Why a sidecar — cost and feasibility

The review raised a fair question: if every entry is looked up in the band table, do new downloads
become slow? Measured on 2026-12-10 (this machine, arm64 Python 3.10, local production-sized DBs):

| Operation | Measured cost |
|---|---|
| Band lookup inside `_enrich_entry` | one `dict.get` — `_load_word_bands` loads the whole language into an in-memory dict once per process (`utils_dictionary.py:464-516`); no per-entry I/O |
| Full French export build (381,102 entries, enrichment included) | **25.6 s** build + **2.4 s** JSON serialisation → 184 MB raw JSON; server then writes SQLite + gzip (final gzip 28 MB) |
| Band index build for the sidecar (`build_cefr_index` reuse) | **fr 4.9 s / 15,693 rows**, **de 5.3 s / 21,583 rows**, **ja 1.1 s / 25,358 rows** |
| HSK roster build for the sidecar (`build_hsk_index` reuse) | **hsk_2025 0.25 s / 10,959 rows / 0.20 MB gzip**, **hsk_2010 0.05 s / 4,989 rows / 0.09 MB gzip** |
| Sidecar payload size (JSON estimate; SQLite/gzip similar) | **~76–84 bytes/row → ~1.2–1.9 MB raw, roughly 0.3–0.5 MB gzip**, plus ~0.3 MB gzip HSK for `zh`/`lzh` |

So the band *lookup* is free relative to the work the export already does. The expensive part is
rebuilding and re-shipping the whole payload. Two consequences drive the design:

1. **Fixing only the export cache key would be correct but wasteful.** Adding `word_frequency.db` mtime
   to the cache key would invalidate every language's export on every reband: one full rebuild per
   requested language on the server (≈30 s+ for big languages) and a **17–46 MB re-download per
   device** for a change worth a few hundred kilobytes.
2. **A sidecar decouples the clocks.** The dictionary payload changes only when dictionary content or
   the export shape changes; the sidecar changes on every reband and costs seconds to build and a
   fraction of a second to transfer.

The sidecar build is lazy per language (first request for that language) and cached with a
content-addressed key (see §Caching). Nothing pre-builds the 39 banded languages at startup.

## Build provenance: what is reproducible today (verified 2026-12-10)

The two server databases have very different provenance, and that asymmetry is the real reason the
band data needs its own artifact.

| Database | Built by | Inputs | Inputs version-tracked? | Reproducible from a clean clone? |
|---|---|---|---|---|
| `data/dictionaries.db` (~1.5 GB) | `import_dict_to_sqlite.py` — **offline, no network calls** | `data/dictionaries/**` (3,997 tracked files, ~1.1 GB: CEDICT, EDICT, Kengdic, CC-Canto, Klingon, Open Russian, the Wiktionary CSV set) + `data/frequency-lists/*.csv` (42 tracked Zipf CSVs, ~17 MB) | **Yes**, both directories are in git | **Yes** — script + Python deps, no external service or credential |
| `data/word_frequency.db` (~1.06 GB locally, 3.11 GB in production) | `import_word_frequency.py`: `fetch` pages the **Sketch Engine API** (licensed; keys in `apikeys.json` / `SKETCH_ENGINE_KEYS`), `platform` reads Supabase `youtube_videos.subs_l2`, then `calibrate` / `bands` / `backfill` / `map-zipf` | Raw corpus counts (3.37 M `word_frequency` rows) and the derived 1.78 M `word_band` rows exist **only inside the built DB**; the tracked artifacts are the 41 ladder CSVs (`data/word_bands/`, 164 KB), the 42 Zipf CSVs and `word_pivot/concepts.csv` | **No** — only config/inputs are tracked, not the counts (SPEC-124 §Where the data lives says so explicitly) | **No** — needs a Sketch Engine subscription, Supabase credentials and the spaCy models |

Both built files are gitignored (`zerotohero-python-server/.gitignore:10-11`) and production gets them
by copying the built file to the host. So today:

- a dictionary DB is reproducible, reviewable and diffable from git;
- the band DB is **not**: the exact served bands cannot be rebuilt from a checkout, and the mtime of a
  built file is the only identity a client can be handed.

### Recommendation (D9): track the pruned serving band table

Track the population that serving actually consumes, not the raw corpus counts:

- **Artifact**: `data/word_bands/serving_band_<ladder>_<lang>.csv` per language, one row per served
  head: `head, pos, band, tokens, source`. It is exactly the `build_cefr_index` collapse
  (`routes/word_list.py:337-411`): easiest band per lemma, restricted to dictionary headwords and the
  vocabulary filter. The ladder CSVs (`band_definition_*`) are already tracked; add a small
  `band_run_<ladder>.json` for the audit fields.
- **Measured size (2026-12-10, local production-sized DB)**: 39 banded languages, **433,517 rows,
  16.0 MB raw CSV / 3.2 MB gzip**, 0.2–1.0 MB per language. The Python repo already tracks ~1.1 GB of
  dictionary sources, so this is small; plain CSV keeps band changes reviewable in a diff, and git
  delta-compresses successive mostly-identical revisions well.
- **What it buys**
  1. **Reproducibility**: a serving-only band DB and the sidecar become a deterministic function of
     tracked data. The licensed corpus is needed only to *recalibrate* a ladder, never to serve or to
     rebuild the current one.
  2. **A real version token**: `band_version` becomes a content hash instead of an mtime
     (see §Versioning), so an identical rebuild no longer causes a spurious client refresh, and a
     reviewable rollback is just a revert.
  3. **Auditable band changes**: a reband shows up as a CSV diff with a commit message, not as a
     silently replaced binary on a host.
  4. **CI can verify parity**: build the sidecar and compare it with `/dictionary/lookup` samples on
     every change.
  5. **Optional deployment shrink**: production could serve from a small band DB built from the CSVs
     instead of the 1.06–3.11 GB ingestion DB. That is a separate ops change and not required for this
     spec, but it is the natural follow-up.
- **Costs / limits**: +16 MB per band revision in git; CI must regenerate the artifact when either
  source changes (dictionary additions change the pruned population); the raw 3.37 M-row corpus counts
  stay external and out of scope. Regeneration order is dictionary DB → prune → commit, so the artifact
  can never reference a head the dictionary does not have.

### Why this does not mean "version-track the whole frequency DB"

The 3.37 M `word_frequency` rows are ingestion evidence produced by a licensed external service. They
are not the serving contract, they are not needed to serve, and committing them would add roughly an
order of magnitude more data for no offline benefit. The line is: **serving output is tracked; corpus
ingestion stays external.** A later full-catalog rebuild can supply new evidence and produce a new
serving artifact through the same path.

## Alternative considered: bake band data into `dictionaries.db` (rejected)

The proposal was: have `import_dict_to_sqlite.py` bake the level/band scores into dictionary rows, so
(a) offline dictionaries ship correct bands with no client merge logic and (b) mobile Word Lists can be
computed from the dictionary file alone with no separate index.

The two goals are real, but baking is the wrong lever for both. It was evaluated against the measured
costs above and rejected (D8).

**It only fixes fresh downloads, not the bug we are fixing.** A dictionary downloaded before a reband
keeps its baked levels forever; there is no machinery that revisits it. To make existing installs
current you must either force a full re-download on every reband (17–46 MB per language; ADR-0031
explicitly rejects forced re-downloads, and the review's whole feasibility concern was avoiding exactly
that) or ship a small refresh artifact. That refresh artifact *is* the sidecar — so baking does not
remove it, it only makes the first download's payload current, which the sidecar already does by being
part of the download flow.

**The per-reband cost explodes.** `dictionaries.db` is a ~1.5 GB build; a reband would rebuild (or
UPDATE, same mtime problem) and redeploy it. Worse, the export cache key is `dictionaries.db` mtime +
`_DICT_EXPORT_VERSION` (`routes/dictionary.py:682-687`): touching the dictionary DB invalidates **every
language's** export cache, so the next download request rebuilds a full export (measured: 25.6 s build
+ 2.4 s serialise for French's 381,102 entries, plus SQLite write and gzip; English is larger) and
every device re-downloads 17–46 MB. Band rebands are frequent — SPEC-124 shipped seven production
deployments in the 2026-12-05 → 12-07 rollout window — while dictionary content changes rarely. Coupling
the two makes the frequent operation pay the rare operation's cost.

**It contradicts a documented, reasoned decision.** SPEC-124 §Where the data lives keeps them apart on
purpose ("That file is 1.5 GB and is rebuilt by `import_dict_to_sqlite.py`; word frequency has a
different refresh cadence … and wants an atomic rebuild"), and SPEC-124 §Not inside `dictionaries.db`.
Baking would supersede that decision; nothing in this review justifies superseding it.

**It does not actually remove the merge logic.** Whatever is baked is frozen at build/download time, so
the client still needs a rule for "payload level vs current band" — either "show the frozen value"
(stale, the bug) or "overlay current band data" (the merge this spec specifies). The overlay is one
helper function over an indexed sidecar; that is cheaper than either forced re-downloads or a second
1.5 GB artifact with its own version skew.

**On-device Word Lists do not need it.** The sidecar's `band_word` rows are exactly the level/pos/
tokens/order columns the list needs (433 k rows total across 39 languages; 0.3–1 MB gzip per language),
so the list can be computed on device from the downloaded dictionary plus the sidecar. One extra
small file is a better trade than re-downloading a 17–46 MB dictionary every reband.

**Honest counterpoints.**

- *One runtime DB is simpler than two.* True. If that is the goal, the cheaper route is to serve
  online from a **serving-only** band DB built from the tracked CSVs (D9) — small, reproducible and
  separately versioned — not to fold band data into the 1.5 GB dictionary DB. This spec does not
  require that switch; it only makes it possible.
- *Fewer client artifacts.* Also true, but the second artifact is the reason a reband is cheap. The
  sidecar exists to decouple the clocks; the cost is ~20 lines of overlay code.
- *Baking belongs in the pipeline if band data and dictionary data ever become the same release event*
  (for example, curriculum levels baked from versioned dictionary sources and shipped together with the
  dictionary). That is not the current reality: frequency bands are re-derived from corpora that are
  not part of the dictionary import at all.

**Optional middle ground, not adopted here.** If a future consumer needs the payload to be
self-consistent even without the overlay, bake the band fields *at export time* (the export already
runs `_enrich_entry`, so they are present) and add the band artifact's identity to the export cache
key. That keeps `dictionaries.db` untouched and costs one server-side export rebuild per language per
band revision, with no per-device re-download because the sidecar still fixes devices. It is hygiene,
not a requirement.

## Data contract

### Artifact

One precompiled, gzipped SQLite file per language, built the same way as the dictionary payload
(`zerotohero-python-server/routes/dictionary.py::_build_precompiled_db_gz` is the template). Suggested
schema:

```sql
-- One row per language.
band_meta (
  l2            TEXT PRIMARY KEY,
  ladder_version TEXT NOT NULL,   -- SERVING_LADDER, e.g. 'cov-2026-12'
  band_version  TEXT NOT NULL,    -- opaque equality token, see §Versioning
  has_bands     INTEGER NOT NULL, -- 0 for languages with no band table
  banded_entries INTEGER NOT NULL,
  word_rows     INTEGER NOT NULL,
  built_at      TEXT NOT NULL
);

-- Badge overlay, keyed by dictionary entry id (exact per-entry parity).
band_entry (
  entry_id   TEXT PRIMARY KEY,    -- dictionary row id, e.g. 'cedict:1234'
  head_key   TEXT,                -- lowercased head fallback; only populated for HSK
                                  -- languages (their band_word table is not built)
  band       INTEGER NOT NULL,    -- 1..7
  source     TEXT NOT NULL        -- served provenance string (see below)
);

-- Word List population (SPEC-126 collapse rules), one row per head.
-- Built for CEFR Word List languages only; HSK languages use hsk_word.
-- Keyed by case-sensitive `head` exactly like the online index: keying on the
-- lowercased form silently collapsed case variants (40 French rows) and made
-- offline totals disagree with online.
band_word (
  head        TEXT PRIMARY KEY,
  head_key    TEXT NOT NULL,      -- lowercased head, for the badge fallback
  entry_id    TEXT,               -- dictionary entry the card opens
  band        INTEGER NOT NULL,
  pos         TEXT,               -- already mapped to the word-list POS keys
  tokens      INTEGER NOT NULL DEFAULT 0,
  source      TEXT NOT NULL,
  ordinal     INTEGER NOT NULL    -- rank in the server's list order (band, -tokens, head)
);
CREATE INDEX idx_band_word_order ON band_word(ordinal);
CREATE INDEX idx_band_word_head_key ON band_word(head_key);
CREATE INDEX idx_band_entry_head_key ON band_entry(head_key);

-- HSK roster for zh/lzh only (SPEC-126 §Data sources). One row per syllabus word.
hsk_meta (
  scale        TEXT PRIMARY KEY,   -- 'hsk_2025' | 'hsk_2010'
  row_count    INTEGER NOT NULL,
  built_at     TEXT NOT NULL
);
hsk_word (
  scale        TEXT NOT NULL,      -- 'hsk_2025' | 'hsk_2010'
  entry_id     TEXT NOT NULL,      -- resolved CEDICT entry id (SPEC-126 _pick_entry)
  head         TEXT NOT NULL,
  pinyin       TEXT NOT NULL,
  pinyin_search TEXT NOT NULL,     -- tone-less pinyin, for field=pinyin
  search       TEXT NOT NULL,      -- head + tone-less pinyin: the server's
                                   -- combined keyword haystack (field=all)
  level        TEXT NOT NULL,      -- '1'…'6', '7-9' (2025 only)
  numeric      INTEGER NOT NULL,   -- cross-scale band 1..7
  pos          TEXT,               -- mapped POS key; NULL on hsk_2010 (no POS column)
  ordinal      INTEGER NOT NULL,   -- server order (numeric, head)
  PRIMARY KEY (scale, head, level) -- a head can appear in more than one level: 71 heads in HSK 2025
);
CREATE INDEX idx_hsk_word_order ON hsk_word(scale, ordinal);
```

`source` carries the **served** provenance string, not the raw `word_band.source`: the server serves
`cov-2026-12` when the underlying row is `fetched`, and `lemma` / `targeted` / `zipf-mapped` otherwise
(`utils_dictionary.py:568-580`). The client therefore copies `source` verbatim and never re-derives it.

**Sizing (as built, 2026-12-10).** The label is not stored: the client derives
`level_label` from `band` with `SCALES.cefr.labels` in `@langplayer/shared`, and `numeric` equals
`band`, so neither is duplicated per row. Measured gzipped sidecar payloads:

| Language | band_entry | band_word | hsk_word | gzip |
|---|---:|---:|---:|---:|
| fr | 15,693 | 15,693 | — | 1.14 MB |
| de | 16,290 | 21,583 | — | 1.44 MB |
| ja | 25,235 | 25,358 | — | 1.46 MB |
| zh | 21,326 | — (HSK list) | 15,948 | 1.67 MB |
| lzh | — (no bands) | — | 15,948 | 0.78 MB |
| hi (no bands) | — | — | — | ~1 KB |

First build is under 6 s per language and cached by content version afterwards, so the artifact is a
sub-2 MB refresh rather than a 17–46 MB dictionary re-download.

**HSK sizing and build (required, D10).** The roster rows are small because the syllabi are small, and
they are already version-tracked (`data/dictionaries/hsk_3.0_2025.csv`, `hsk_2010.csv`), so this part is
reproducible today with no new artifact: measured **`hsk_2025` 10,959 rows / 0.54 MB raw / 0.20 MB gzip**
(bands 300 / 198 / 499 / 997 / 1,595 / 1,792 / 5,578; 10,887 distinct heads, 71 of which appear in more
than one level) and **`hsk_2010` 4,989 rows / 0.22 MB raw / 0.09 MB gzip** (bands
150 / 146 / 298 / 598 / 1,299 / 2,498), built by reusing `build_hsk_index`
(`routes/word_list.py:298-335`). The `zh` and `lzh` sidecars each carry both scales (~0.3 MB gzip
extra); the duplication is cheaper than a second artifact kind and keeps one sidecar per downloaded
language. HSK `entry_id`s are advisory: the client must fall back to a head lookup if an id no longer
resolves, so a CEDICT revision does not require a new sidecar.

### Build rules

- **Source of truth.** Once D9 lands, the builder reads the tracked
  `serving_band_<ladder>_<lang>.csv` and uses `dictionaries.db` only to resolve entry ids and confirm
  headword/vocabulary eligibility. Before the tracked artifact exists for a language, it reads
  `word_band` directly. Both paths must produce identical rows; CI asserts that during the transition.
- **Population.** Reuse the exact collapse and filter rules the server already applies:
  `word_band` rows for `SERVING_LADDER`, easiest band per lemma, restricted to dictionary headwords
  and passing `_is_vocabulary_entry` — i.e. the existing `build_cefr_index(l2)` population in
  `routes/word_list.py:337-411`. This gives parity by construction instead of a second set of rules
  that can drift.
- **`band_entry`** carries the dictionary entry id that `build_cefr_index` resolved for each head
  (`_resolve_entries`), so a lookup by entry id resolves the exact card the online badge would
  describe.
- **`band_word`** carries the word-list columns (`head`, `entry_id`, `pos`, `tokens`) and a
  precomputed `ordinal`, so the offline Word List pages in server order without client sorting. It is
  keyed by case-sensitive `head` (the online index's key), because collapsing on the lowercased form
  would drop case variants and make offline totals disagree with online.
- **`hsk_word.search`** is head + tone-less pinyin, matching the server's combined keyword haystack, so
  a query spanning the boundary (`有 y`) behaves the same offline.
- **Word List population.** For HSK languages, build `hsk_word` from `build_hsk_index(scale)`
  (`routes/word_list.py:298-335`), which reads the tracked roster CSVs, matches each word to its CEDICT
  entry with `_pick_entry` (pinyin-aware) and collapse the roster duplicates. Both scales are built for
  `zh` and `lzh`. The list must match the online list, not `cedict.level` (SPEC-126 §Data sources
  decisions 1–2).
- **Curriculum languages** (`zh`, `lzh`, `ru`): the sidecar contains only the frequency-derived rows.
  HSK / Open Russian levels stay in the dictionary payload and are never overlaid. HSK *list* rows are
  separate data and do not participate in the badge overlay.
- **Languages without bands** (`hi`, `ta`, `ur`, `hy`, plus the 40 Wiktionary-only languages): serve a
  valid sidecar with `has_bands = 0` and empty tables. The client treats `has_bands = 0` as "keep the
  entry's legacy Zipf level", which matches the online fallback (`utils_dictionary.py:592-611`).
- **Determinism.** For the same inputs the artifact must be byte-stable except for `built_at`; the
  version token must not depend on row order or on a timestamp alone.

### Versioning

`band_version` is an opaque equality token derived from the tracked inputs that feed the sidecar (D9):

```
band_version = f"{SERVING_LADDER}-{BAND_SIDECAR_SCHEMA}-{sha256(inputs)[:16]}"
```

`inputs` is the ordered concatenation of every tracked file that determines this language's sidecar
rows: the language's `serving_band_<ladder>_<lang>.csv`, plus — for `zh`/`lzh` — both HSK roster CSVs
(`hsk_3.0_2025.csv`, `hsk_2010.csv`). Hashing the roster files is what makes an HSK syllabus update
propagate as a sidecar refresh with no app release.

- `SERVING_LADDER` is the serving ladder (`utils_dictionary.py:56`).
- `BAND_SIDECAR_SCHEMA` is a small integer bumped whenever the sidecar schema or the build rules change.
- Because the hash covers the tracked inputs, **identical inputs produce an identical token** and a
  rebuild no longer causes a spurious client refresh. The token changes exactly when the reviewable
  data for that language changes.
- Dictionary-only changes (a CEDICT/EDICT revision) do **not** change the token: `band_entry` and
  `hsk_word` ids are advisory and the client falls back to a head lookup, so a dictionary refresh does
  not need a sidecar rebuild.

During the transition, before the tracked CSVs exist for a language, the builder may fall back to an
mtime suffix (`-wf<ns>-dict<ns>`); a client never mixes the two forms, and the fallback is removed once
D9 is complete.

`_DICT_EXPORT_VERSION` is intentionally **not** part of this token, and a reband never bumps it. A
dictionary payload built before a reband is still a valid payload; the sidecar is the freshness channel.
Clients treat the token as opaque and only test equality.

### Endpoints

Both are additive; old clients ignore them and new clients ignore unknown fields.

1. **`GET /dictionary/download/bands?l2=<code>`** — the gzipped precompiled sidecar.
   - Headers: `X-Band-Version`, `X-Band-Ladder`, `X-Band-Has-Bands`, `X-Band-Has-Hsk`,
     `X-Band-Count`.
   - `Content-Disposition: attachment; filename="bands_<l2>.db.gz"`.
   - Same `format` rules as the dictionary endpoint are not needed: this artifact is only useful as a
     file. (A JSON variant may be added for debugging; it is not a client path.)
2. **`GET /dictionary/download/languages`** — add per language:
   `bandVersion`, `bandLadder`, `hasBands`, `bandEntries`, `hasHsk`. Existing fields are unchanged.

### Caching

- Bucket: `dictionary_download` (the existing two-tier remote cache, SPEC-037).
- Key: `bands_{l2}_{SERVING_LADDER}_{BAND_SIDECAR_SCHEMA}_{sha8}.db.gz`, where `sha8` is the first
  bytes of the tracked artifact's content hash (the same input as `band_version`). During the
  transition, languages without a tracked artifact use the mtime form
  `bands_{l2}_{wf_mtime}_{dict_mtime}_{ladder}_{schema}`.
- The key deliberately includes the band data's identity — the opposite of the dictionary payload key,
  and the reason a reband costs one sidecar rebuild instead of every export. A content hash also avoids
  rebuilding when either database is rewritten byte-identically.
- Build is guarded by the same per-key lock pattern as the dictionary export so two concurrent
  requests cannot both build the file.

## Client design

### Storage

| What | Where | Notes |
|---|---|---|
| Sidecar file | `Documents/dictionaries/bands_{l2}.db` | Replaced atomically (download to temp, verify, move), mirroring `savePrecompiledDictionary` |
| Metadata | central `dictionary.db` → new table `band_meta` (`l2`, `downloaded_at`, `band_version`, `ladder_version`, `has_bands`, `row_count`, `size_bytes`) | Additive migration; same pattern as `lemma_meta` in SPEC-018 |

The sidecar is **not** written into the per-language dictionary file: the dictionary file must stay
replaceable by the existing download path and byte-identical to what the server built.

### Badge overlay (single choke point)

Overlay in the offline read helpers, not in the UI, so every surface (popup, entry page, saved-word
cards opened from disk, Word List cards) gets the same answer. The helpers are
`lookupOfflineByL2`, `lookupOfflineManyByL2` and `getOfflineEntryById` in
`apps/mobile/lib/dictionary-db.ts`; the overlay itself should be one exported function, e.g.
`applyOfflineBands(l2, entries)`, called at the end of each.

Algorithm (per entry parsed from `entry_json`):

```
bands = bandStore.get(l2)              # null when not downloaded
if bands == null or bands.has_bands == 0:
    return entry                       # legacy Zipf snapshot is already parity
if entry.levelBasis == "curriculum":
    return entry                       # HSK / Open Russian stay untouched

row = bands.byEntryId(entry.id) ?? bands.byHeadKey(entry.head.toLowerCase())
if row != null:
    entry.frequencyLevel = row.band
    entry.levelBasis     = "provisional"
    entry.levels         = [{ scale: "cefr", value: SCALES.cefr.labels[row.band],
                              numeric: row.band, basis: "provisional",
                              source: row.source }]
else:
    entry.frequencyLevel = null        # online: no implicit Zipf fallback for a banded language
    entry.levelBasis     = null
    entry.levels         = null
```

Details that matter:

- **Lookup by entry id first**, then by lowercased head. The id path is exact per dictionary row; the
  head path covers other homograph rows of a banded head (see §Risks for the residual edge case).
- **Lazy, indexed reads.** Do not load `band_word` into JS memory (≈25 k rows would be a few MB per
  language). Open the sidecar once per language, keep the handle and a small LRU of recent hits, and
  serve the popup's multi-word batch with one `IN (…)` query.
- **Clear when absent.** For a banded language, absence from the sidecar means "no badge", exactly as
  online. Do not fall back to the entry's frozen band — that is the bug this spec exists to remove.
- **No change to tier order.** This runs inside tier 2 (offline), before the UI, so offline stays ahead
  of online as [SPEC-013 §Implementation Plan Phase 4](013-mobile-offline-dictionary.md) documents.

### Download and refresh flow

1. **First download** (`DictionaryContext.startDownload`): dictionary payload → sidecar → lemma table /
   tokenizer packs (existing sidecars). The sidecar step is placed immediately after the dictionary
   install and is **non-fatal**: if it fails, the dictionary is usable, badges fall back to the frozen
   snapshot, and the offline-dictionaries screen shows "Update available" so it can be retried. Reuse
   the existing per-phase progress UI (`phase: 'bands'`, ~92–94 %).
2. **Manual update**: on the Offline Dictionaries screen, a downloaded language shows
   **Update available** when the server's `bandVersion` differs from the stored one, with a one-tap
   **Update** that fetches only the sidecar. This also gives SPEC-013's long-documented but never
   implemented "update indicator" (§Edge Cases, §Open Questions 2) a concrete behaviour.
3. **Automatic sidecar refresh**: on app foreground and on L2 activation, when the network is available
   and Offline Mode is not enabled, fetch `/dictionary/download/languages` once (it is already the
   screen's manifest call) and refresh any downloaded language whose `bandVersion` is stale. Full
   dictionaries are **never** refreshed automatically.
4. **Dictionary-level update** (optional, separate from bands): the same manifest comparison can flag
   a dictionary whose `totalEntries`/`version` changed. This is the existing "must re-download" case
   from ADR-0031; it stays manual and is shown as a distinct "Dictionary update" state so users do not
   confuse it with a band refresh.

### Migration and compatibility

| Situation | Behaviour |
|---|---|
| Existing install, app updated, online | No sidecar yet → frozen snapshot badges; the first manifest check fetches each downloaded language's sidecar automatically (one small request per language) |
| Existing install, app updated, offline | Frozen snapshot badges until a network refresh; documented degraded state, surfaced by the same "Update available" state on the screen |
| New download, current app | Dictionary + sidecar together; badges match online immediately |
| Old app version | Unaffected; the new endpoint and manifest fields are additive |
| New app, old server (fields absent) | Treat as unknown: no update prompt, freeze the snapshot; do not crash |
| Language without bands | `has_bands = 0`; entry's legacy Zipf level is kept, matching online |

## Word List offline (Phases 4–5)

The index SPEC-126 needs is mostly already on the device: the sidecar holds the level/pos/order
columns, and the downloaded dictionary holds the cards. The plan is an offline data adapter behind
`fetchWordListPage` (`apps/mobile/lib/word-list.ts`) — the screen keeps its controls, filters and
`Load more`; only the data source changes. The adapter has two backings selected by
`WORD_LIST_HSK_L2S` (`packages/shared/src/word-list.ts:77`): `band_word` for CEFR languages and
`hsk_word` for HSK languages.

**Phase 4 — CEFR (`band_word`):**

| SPEC-126 behaviour | Offline implementation |
|---|---|
| `available` / `scales` / `levels` | From `band_meta.has_bands` and `COUNT(*) GROUP BY numeric` over `band_word` |
| Level filter | `WHERE numeric = ?`, index on `ordinal` |
| `posGroups`, POS filter | `GROUP BY pos` / `WHERE pos = ?` (cross-filter rule preserved: facets computed against the other filters) |
| Keyword `q`, field `head` | `LOWER(head) LIKE '%' || ? || '%'` |
| Field `pinyin` | Not applicable to CEFR data; the picker hides it (same as the server, which has no reading field for banded languages) |
| Ordering | `ORDER BY ordinal` — the server's `(numeric, -tokens, head)` order precomputed |
| Paging | `LIMIT 60 OFFSET ?`, `Load more` |
| Card | Resolve the entry by `band_word` → dictionary entry (id where available, else head) from the offline dictionary, then run the same SPEC-137 badge overlay |
| Unsupported / no data | `available: false` → the existing empty state; never a blank grid |

**Phase 5 — HSK (`hsk_word`, required):**

| SPEC-126 behaviour | Offline implementation |
|---|---|
| Scale switch | `hsk_2025` · `hsk_2010` pills are already local (`wordListScalesFor(l2)`, same source as online); the adapter reads the matching `hsk_word.scale`. Switching resets level/POS and keeps the keyword, per SPEC-126 |
| Level pills | `SELECT level, COUNT(*) … GROUP BY numeric`; HSK 2025 shows 1–6 and 7-9, HSK 2010 shows 1–6 only (the roster has no 7-9 band) |
| POS categories | `pos` is populated for `hsk_2025` only; `hasPos=false` hides the Categories toggle for `hsk_2010`, exactly as online |
| Keyword `q` | Case-insensitive substring of `head_search`, **or** of `pinyin_search` (tone-less pinyin: `ai` finds 爱 and 买) |
| Field scoping | `head` / `pinyin` / all — the picker is already local (`keywordFields(l2)`) |
| Ordering | `ORDER BY ordinal` — the server's `(numeric, head)` order precomputed |
| Paging / cards | 60 per page; resolve `entry_id` against the offline CEDICT file, falling back to the roster head if the id no longer resolves, then the badge overlay (curriculum levels win) |
| `available` | The `zh`/`lzh` sidecar always carries both scales; `available: false` only if the sidecar is missing (then the screen shows the update state, not a network error) |

Both scales are present in one sidecar, so the offline list behaves identically for `zh` and `lzh` and
does not depend on `cedict.level` for membership (SPEC-126 decision 2). The badge on a card can still
differ from the roster level — that is the same online inconsistency SPEC-126 records, not a new one.

**Notice fix (same phases):** `word-list.tsx` currently passes `requiresDictionary` to
`OfflineFeatureNotice`, which tells the user to download a dictionary when they have none — the
dictionary does not make the list work — and hides the notice when they do, leaving an unexplained
error. Replace it with honest states: (a) sidecar present and current → the list works offline;
(b) sidecar missing/stale → "Update offline data" with a refresh action; (c) no sidecar because the
language has no list data → a plain "needs a connection" message. There is no state in which the Word
List asks the user to download a full dictionary.

## States and edge cases

- **Sidecar missing but dictionary present** — snapshot badges; "Update available" on the screen.
- **Sidecar newer than the dictionary** — allowed; the overlay only needs the entry's id/head.
- **Dictionary deleted** — delete the sidecar and its `band_meta` row together (one action, as today).
- **Download cancelled mid-sidecar** — dictionary stays installed; sidecar temp file removed; state
  becomes "Update available", never a half-written sidecar.
- **Language with no bands** — empty sidecar, `has_bands = 0`, snapshot kept; CEFR Word List shows
  `available: false` when opened offline.
- **HSK language (`zh`/`lzh`)** — sidecar always carries both roster scales; the Word List works
  offline with the scale switch, level pills and POS categories (2025 only). A missing sidecar shows
  the "Update offline data" state, never a network error.
- **HSK roster id no longer resolves** — fall back to a head lookup in the downloaded CEDICT file; this
  is why a CEDICT revision does not require a sidecar refresh.
- **Curriculum entry in a banded language** (`zh` non-HSK row, `ru` covered row) — curriculum wins;
  non-curriculum rows of the same language get the overlay.
- **Sidecar version changes while a lookup is in flight** — lookups read the currently opened handle;
  swap on next open after the atomic replace (same rule as the dictionary file).

## Implementation plan

| Phase | Scope | Definition of done |
|---|---|---|
| P0 | Build provenance (D9): `import_serving_bands.py` that prunes `word_band` to the serving population and writes `serving_band_cov-2026-12_<lang>.csv`; commit the 39 CSVs (433,517 rows, 16.0 MB) and a `band_run` metadata JSON; CI step regenerates from `word_frequency.db` + `dictionaries.db` and fails on drift; document the serving-only DB rebuild | A clean clone plus tracked CSVs rebuilds the serving band table and the sidecar with **no Sketch Engine or Supabase access**; two builds are byte-identical and produce the same `bandVersion` |
| P1 | Server: sidecar builder (`import_band_sidecar.py` or a function used by the route), schema (`band_*`, plus `hsk_*` for `zh`/`lzh`), `band_meta`, content-hash version token, `/dictionary/download/bands`, manifest fields, content-addressed remote-cache key | `bands_fr.db.gz` downloads and opens; its rows match `build_cefr_index('fr')` and the live `/dictionary/lookup` badges on a sample; `bands_zh.db.gz` contains both HSK scales matching `build_hsk_index`; editing a `serving_band_*.csv` or an HSK roster CSV changes `bandVersion` and rebuilds the sidecar; an identical rebuild does **not** change it |
| P2 | Client: `band_meta` migration, sidecar download/install in `startDownload`, `applyOfflineBands` in the three offline read helpers, delete-with-dictionary | Airplane mode: `cuillère` offline shows B2 (same as online) after a sidecar refresh even though the dictionary payload was built before the reband; curriculum badges unchanged (`学生` HSK, `вода` Open Russian) |
| P3 | Update surfacing: manifest comparison, "Update available" + one-tap sidecar refresh, auto-refresh on foreground/L2 switch, distinct dictionary-update state | Sidecar-only update downloads < 1 MB and does not touch `dict_{l2}.db`; a stale-language row shows the indicator after a new tracked band CSV is published; no full dictionary re-download is triggered |
| P4 | Offline Word List adapter for **CEFR** languages (`band_word`) + honest notices | Airplane mode: level facets, POS facets, keyword filter, ordering, paging match the online list for a sample page; no dictionary-download prompt for a feature the dictionary does not power |
| P5 (**required**) | Offline Word List for **HSK** languages (`hsk_word`) — both scales, scale switch, level pills, POS categories (2025 only), tone-less pinyin keyword and field scoping | Airplane mode: `zh` and `lzh` lists match the online roster counts level by level (2025: 300/198/499/997/1,595/1,792/5,578; 2010: 150/146/298/598/1,299/2,498), the 2025↔2010 switch resets level/POS and keeps the keyword, pinyin search finds 爱 for `ai`, and HSK 2010 has no Categories toggle |

## Acceptance criteria

- [ ] For a banded language, an offline lookup returns the same `frequencyLevel` / `levels[0].value`
      as `POST /dictionary/lookup` at the same server state, for at least the 120-word sample used in
      the 2026-12-10 review.
- [ ] Curriculum badges (`zh` HSK, `ru` Open Russian) are identical before and after the overlay.
- [ ] Changing `word_frequency.db` (with `dictionaries.db` untouched) changes `bandVersion` and
      refreshes the offline badge via a sidecar download **without** re-downloading the dictionary.
- [x] `/dictionary/download` bytes and `_DICT_EXPORT_VERSION` are unchanged by this work.
- [x] A clean clone plus the tracked band CSVs rebuilds the serving band table and the sidecar with
      no Sketch Engine or Supabase credentials; two builds are byte-identical and share one
      `bandVersion`. (`import_serving_bands.py --check` and the sidecar tests verify this.)
- [x] Publishing a new band revision requires only new `serving_band_*.csv` files — no
      `dictionaries.db` rebuild, no `_DICT_EXPORT_VERSION` bump, and no forced dictionary re-download.
- [x] Offline-first tier order is unchanged; a downloaded dictionary still wins over the online tier.
- [x] Sidecar gzip is under 2 MB for every supported language and the sidecar build is under 10 s per
      language on the production-sized DBs. (Measured 1.14–1.67 MB; ≤5.2 s first build.)
- [x] Offline Word List (CEFR): facets, keyword, ordering and paging reproduce the server's list for
      the sampled pages. (Server-side parity tests compare totals, every level count, page order and
      keyword/POS combinations against `build_word_list`; device walk-through pending.)
- [x] Offline Word List (HSK, required): `zh` and `lzh` level counts match the rosters exactly
      (2025: 300/198/499/997/1,595/1,792/5,578; 2010: 150/146/298/598/1,299/2,498), the scale switch
      behaves as SPEC-126, pinyin keyword search works (all field scopes parity-tested), and HSK 2010
      hides POS categories. (`lzh` carries the same tables; device walk-through pending.)
- [x] The HSK roster rows add **under 0.5 MB gzip** to the `zh`/`lzh` sidecar and build in under 1 s.
      (Measured 0.29 MB gzip for both syllabi, ~0.3 s.)
- [x] The `requiresDictionary` notice no longer appears for the Word List in any state; the three
      offline states (works / update offline data / needs connection) replace it.

**Still to verify on a device (no simulator/device run was performed in this implementation round):**
the 120-word offline-vs-online badge parity, HSK/Open Russian curriculum badge stability across a
sidecar refresh, and the end-to-end offline Word List walk-through (scale switch, category view, Load
more). The server-side parity tests cover the data; the device pass covers the UI wiring.

## Risks

- **Parity edge cases.** The overlay resolves by entry id first and lowercased head second. A head
  that is both a proper noun and a common word, or two case-distinct lemmas in German, can still
  differ from the online badge by one row. Accepted; the id-first path keeps the common case exact.
- **Artifact regeneration.** The tracked serving CSV is pruned to the dictionary population, so adding
  dictionary words without regenerating bands leaves the new heads unbanded until the artifact is
  rebuilt. Mitigation: regenerate in the same CI job that imports dictionary data, and assert that every
  dictionary headword that has a `word_band` row is either present in the artifact or explicitly
  unbanded.
- **Content-hash versioning depends on D9.** Until the tracked CSVs exist for every language, the
  mtime fallback can still produce a spurious refresh; the fallback is removed once P0 completes.
- **Sidecar build depends on both databases.** If either is absent (e.g. a checkout without
  `word_frequency.db`), the endpoint must return a clear error and the client must keep the snapshot
  instead of failing the download. `has_bands = 0` is only for "no bands", not "server missing data".
- **Word List count drift.** Case-collapsed `band_word` rows can make offline counts differ from the
  server by a handful for case-distinct heads; documented rather than papered over.
- **HSK roster vs badge mismatch.** The HSK list level comes from the syllabus roster while the card
  badge comes from `cedict.level`; the two already disagree online for 77 of 2,935 sampled 2025 entries
  (SPEC-126 §Data sources). The offline list reproduces the roster, so it reproduces that known
  inconsistency — it must not be "fixed" client-side by reading `cedict.level`.
- **HSK roster updates.** A syllabus CSV change alters the `zh`/`lzh` `bandVersion` (the version hash
  covers the roster files) and refreshes the sidecar without an app release; the roster CSVs stay the
  single source of truth, so no second copy of HSK data is maintained.
- **Storage.** One extra file per downloaded language (≈0.3–2 MB); negligible next to the dictionary
  itself, but it must be deleted with the dictionary.
- **Licensing.** The sidecar contains derived band labels, not corpus text; the SPEC-124 licensing
  review still governs redistribution.
- **Old clients keep stale badges.** They cannot overlay; the fix reaches them only when the app
  updates. This is accepted (no forced upgrade).

## Rollout and verification

1. Deploy the server endpoints first (additive, no data change). Verify:
   `curl -sD- -o /tmp/bands_fr.db.gz "https://<host>/dictionary/download/bands?l2=fr"` returns
   `X-Band-Has-Bands: 1`, the file opens, and `band_entry`'s row for `cuillère`'s entry id matches the
   live lookup.
2. Ship the client. Verify the 2026-12-10 failing case directly: download `fr` on a device whose
   `.db.gz` cache predates a `word_frequency.db` change; online `cuillère` is B2; the dictionary file
   shows B1 in its `entry_json`; after the sidecar refresh the offline badge is B2 and `dict_fr` was
   not re-downloaded.
3. Verify the Word List offline on a device in airplane mode.
4. Rollback: sidecars are additive. Removing the endpoint or the client overlay returns the app to
   snapshot behaviour; no dictionary data has to be re-generated.

## Open questions

1. **Auto-refresh network policy.** Always-on for a ~0.3 MB payload, or Wi-Fi only? Recommendation:
   always-on when the OS reports a network and Offline Mode is off; the payload is smaller than a
   typical image.
2. **Should the export eventually drop its baked level fields?** It would shrink the payload and remove
   the misleading snapshot, but changing the shape needs `_DICT_EXPORT_VERSION` and a full re-download
   for every language. Not now; revisit with the next dictionary-data change.
3. **Should the Word List gain a "downloaded data only" indicator** so users know the list is offline
   data rather than live? Cosmetic; decide with the UI pass.
4. **Switch production serving to a serving-only band DB built from the tracked CSVs (follow-up to
   D9)?** It would shrink the host artifact from 1.06–3.11 GB to tens of MB and make the served data
   fully reproducible. It is a separate ops/deploy change; this spec only makes it possible.
5. **Tracked artifact format and size.** The pruned CSV is 16.0 MB / 433,517 rows across 39 languages
   (plain text, diffable, delta-compressed by git). If the repo prefers smaller, the same rows can be
   committed gzipped (3.2 MB) at the cost of unreadable diffs. Recommendation: keep plain CSV.

## Dependencies

- SPEC-124 data: `data/word_frequency.db` (`word_band`), `SERVING_LADDER`, committed ladder CSVs.
- New `zerotohero-python-server/import_serving_bands.py` + committed
  `data/word_bands/serving_band_<ladder>_<lang>.csv` (D9, P0) — the tracked serving population.
- `zerotohero-python-server/import_dict_to_sqlite.py` — the reproducible dictionary DB build; its
  output defines the pruned population, so the band artifact is regenerated after it.
- `zerotohero-python-server/routes/word_list.py` — `build_cefr_index` / `_resolve_entries` (CEFR
  sidecar population) and `build_hsk_index` / `_pick_entry` / `read_hsk_roster` (HSK roster rows),
  reused rather than reimplemented.
- `zerotohero-python-server/data/dictionaries/hsk_3.0_2025.csv`, `hsk_2010.csv` — the tracked HSK
  syllabi that the `zh`/`lzh` sidecar carries (no new data source).
- `zerotohero-python-server/routes/dictionary.py` — `_build_precompiled_db_gz`, remote-cache patterns,
  `/dictionary/download/languages`.
- `zerotohero-python-server/utils_dictionary.py` — `_load_word_bands`, `_is_vocabulary_entry`,
  served-level shape.
- `apps/mobile/lib/dictionary-db.ts` — offline read helpers, `dict_meta`, `band_meta`.
- `apps/mobile/contexts/DictionaryContext.tsx` — `startDownload` phases.
- `apps/mobile/lib/dictionary-download.ts` — atomic install pattern to copy.
- `apps/mobile/app/(tabs)/(me)/offline-dictionaries.tsx` — update indicator and one-tap refresh.
- `apps/mobile/lib/word-list.ts`, `apps/mobile/app/(tabs)/(vocab)/word-list.tsx`,
  `apps/mobile/components/OfflineFeatureNotice.tsx` — offline Word List adapter and notices.
- `packages/shared` — `DictionaryEntry` / `ProficiencyLevel` (the overlay writes the same shapes the
  server serves).

## Tracked-language rollout (2026-12-22)

SPEC-126 expands the Word List registry from nine to all 36 tracked CEFR slices, alongside HSK for Chinese and literary Chinese. The mobile offline Word List already consults the shared `supportsWordList` gate and actual installed sidecar metadata (`hasBands`, or `hasHsk` for the rosters), not a separate language allowlist. Do not promise offline availability without the downloaded dictionary and current sidecar; a missing artifact uses the existing update/connection state. No sidecar database migration or offline Level Test is part of this rollout; the latter still uses the online item and choice-generation endpoints.

### Norwegian sidecar alias (2026-12-22)

SPEC-124's narrow `no` → `nb` lexical data alias reuses the tracked Bokmål CSV and its resolved dictionary entry IDs for the `no` sidecar, whose own metadata and filename stay `no`. The Norwegian dictionary manifest/download advertises and serves the corresponding Bokmål dictionary; an old generic Norwegian dictionary needs the normal update before the new sidecar can cover all entries. The manifest/export cache identity changes for the affected `no` dataset; `nb` compatibility is retained.
