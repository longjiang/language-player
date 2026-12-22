# SPEC-124: Word Frequency Bands — Register-Aware Frequency Tables and Cross-Language Banding

## Metadata

- **Spec ID**: SPEC-124
- **Feature**: Register-aware word frequency tables (OpenSubtitles / platform subtitles / web) and
  coverage-based, cross-language-consistent frequency bands for dictionary ordering and badges
- **Status**: in-progress (core pipeline implemented; full-catalog and low-resource data rollout pending — see §Remaining work)
- **Created**: 2026-12-04
- **Last Updated**: 2026-12-10 (rev. 6 — offline downloaded-dictionary band freshness split out to
  [SPEC-137](137-offline-word-frequency-bands.md), which also adds a version-tracked pruned serving
  band table; corrected the offline-export provenance note and the "mobile needs no change" rollout
  claim; rev. 5 recorded what is and is not version-tracked, corrected the raw-ingestion artefact
  description, and added the procedure for restoring the built database to a second dev machine;
  rev. 4 was the 2026-12-05 rollout reconciliation — full platform catalog required, frWaC retained,
  per-language ladders confirmed, French residual tail closed)
- **ROADMAP Phase**: Phase 4: Dictionary (follow-up)
- **Replaces**: the curriculum-level scope this spec carried when it was created in `2fa5e97e5`
  ("Curriculum Word Levels — Real CEFR/Exam Data for Languages Without It"). The curriculum work is
  deferred, not rejected.
- **See also**:
  - [ARCH-004 — Python Dictionary DB Schema](../arch/004-python-dictionary-db-schema.md) § Frequency Data / Word Level Assignment
  - [ARCH-020 — Sketch Engine Architecture](../arch/020-sketch-engine-architecture.md) — corpus list, key handling
  - [ARCH-033 — Difficulty → Level Bucketing](../arch/033-difficulty-level-bucketing.md) — content banding, deliberately *not* this problem
  - [ADR-0006 — Consolidated Lexical Data Types](../adr/0006-consolidated-lexical-data-types.md) — `levels[]` shape
  - [SPEC-066 — SRS Review Page](066-srs-review-page.md) — level-first new-card ordering consumes these bands
  - [SPEC-047 — Corpus Tab (Sketch Engine)](047-corpus-tab-sketch-engine.md) — consumes the same corpus list
  - [SPEC-137 — Offline Word Frequency Bands](137-offline-word-frequency-bands.md) — how downloaded
    dictionaries get current bands without re-downloading the dictionary payload

## Overview

Every dictionary badge in the product is, for almost every language, a **frequency band**: a word's
Zipf score from `data/frequency-lists/zipf_frequency_list_{lang}.csv` is cut into seven bands by
`_derive_level_thresholds` and each band is renamed to a CEFR label by
`level_mapping.frequency_level_to_cefr`. The label asserts "CEFR B2" through
`formatProficiencyLevel` in `packages/shared/src/levels.ts`.

That is two problems wearing one badge:

1. **The label outruns the data.** Frequency rank is not a curriculum level, and no corpus choice
   fixes it (see below).
2. **The underlying numbers are weak.** One Zipf score from one corpus hides the things a leveling
   system actually needs: register, dispersion, document frequency, and lemma/POS identity.

This spec addresses (2): build **register-aware frequency tables** with `lemma+POS` entries, dispersion
and document frequency; define **bands by cumulative token coverage** instead of fixed Zipf cuts; and
keep the bands **comparable across languages** with a concept-pivot consistency check.

The seven CEFR-shaped labels on the card stay exactly as they are. What changes is the data behind
them: a label stops being a single Zipf rank and becomes a register-aware, dispersion-aware band with
recorded provenance. The badge text does not change; the claim it rests on does.

## Decisions (2026-12-04)

- **Label**: the card keeps its seven CEFR-shaped labels (Pre-A1…C2); only the data behind them
  changes. `provisional` is provenance, not a reason to rename or hide the badge.
- **Bands**: seven, defined by cumulative token coverage and calibrated from the vocabulary-size
  benchmarks (`calibrate`) — not fixed Zipf cuts, and not the round-number 60/70/78/85/90/94/97
  ladder that put 60 lemmas in band 1.
- **Registers**: exactly three — `spoken_film`, `platform`, `web`. No optional fourth or fifth.
- **Curriculum levels**: out of scope and deferred (§Deferred). The CEFRLex family is CC BY-NC-SA,
  incompatible with a paid tier, and an ordinal model trained on it tops out around 50–60 % exact.
- **Provenance**: every served level carries `basis` (`curriculum` | `provisional`) and `source`;
  `frequencyLevel` stays for ordering.

## Rollout decisions (2026-12-05)

- **Platform depth**: the 3,000-video registers are samples, not the final corpus. Process every
  catalog video with usable `subs_l2` for every language the platform lemmatizer supports, including
  reprocessing the languages that already have a sample. The configured platform weight remains 0.5
  for the full ingestion and reband, but final sign-off includes checking that weight against the
  full-catalog result; the sample alone cannot approve it.
- **French web corpus**: keep `frWaC`. It is large enough for the 20 k web register and pages roughly
  60× faster than `frTenTen` in the measured fetch. No frTenTen overnight batch is planned; see
  [§French web register: frWaC, not frTenTen](#french-web-register-frwac-not-frtenten).
- **Ladder freeze**: closed. The design is a per-language ladder with a common doubling shape, not a
  single frozen cross-language ladder. The shape is validated on Romance (`fr`, `es`), agglutinative
  (`tr`), segmented (`ja`) and isolating (`vi`) languages.
- **French residual tail**: closed for `cov-2026-12`. Backfill covers the scored population, the
  evidenced Zipf map covers the eligible remainder, and heads without a defensible label stay
  unclassified. Zero residual is not an acceptance goal; see [§Zipf-mapped tail](#zipf-mapped-tail).

## State before this work (verified 2026-12-04)

| Language | Curriculum data in DB | What the badge showed before |
|---|---|---|
| `zh` (also `lzh`) | HSK 2010 + HSK 2025 in `cedict.level` — 12,316 rows | Real HSK level |
| `ru` | Open Russian A1/A2 handpicked (~320 rows) + B1–C2 frequency-derived (5,224 total) | Frequency band, **not** the stored level (see below) |
| `ja` | `edict.level` exists but is **empty** (0 rows) | Frequency band, labelled like JLPT |
| `ko` | `kengdic.level` exists but is **empty** (0 rows) | Frequency band, labelled like TOPIK |
| 40 other Wiktionary languages | `wiktionary.level` is **empty for every language** | Frequency band, labelled CEFR |

Two facts make the current label worse than it looks:

1. **The Russian stored levels were masked.** `_enrich_entry` attached a frequency level to every
   entry and `_enrich_russian` only polyfilled `if not entry.get("levels")`, which never fired. Fixed
   in §As-built.
2. **`ja`/`ko` were levelled by frequency only.** `level_mapping.EXAMS` listed JLPT and TOPIK as if
   they were wired up. The metadata is now marked `data_backed`, so no caller can imply an exam grade
   from a frequency band.

The 2026-12-04 ISO 639-3 fix made every Wiktionary language use its own thresholds instead of one
global table. French distribution after the fix, over the 16,751 unique scored heads: Pre-A1 208,
A1 395, A2 800, B1 1,480, B2 2,637, C1 4,380, C2 6,851 — i.e. **41 % of French words are called "C2"**
because the bottom of a 27k wordfreq list is called C2.

Frequency CSVs ship for 42 codes: `ar bg bn bs ca cs da de el en es fa fi fr he hi hr hu id is it
ja ko lt lv mk ms nl nb pl pt ro ru sk sl sv ta tr uk ur vi zh`. Armenian (`hy`) is **not** present;
the earlier inclusion of `hy` in this list was a documentation error (verified 2026-12-05). At the
start of this work every listed language except `zh` was frequency-only or (for `ru`) frequency-masked.

## As-built — French pilot (2026-12-04)

Implemented in `zerotohero-python-server` (commits `1831429`, `4bd2a34`, `f8718cb`, `1bdc2f4`,
`273efb4`, `9a2add5`, `802ef10`, `f85a5c6`, `fc7dd80`, `4525f8f`) and served through the existing
dictionary API.

| Piece | Location |
|---|---|
| Tables | `data/word_frequency.db` — `word_frequency`, `corpus_stats`, `band_definition`, `band_run`, `word_band` |
| CLI | `import_word_frequency.py` — `fetch`, `platform`, `calibrate`, `bands`, `backfill`, `map-zipf`, `rollout`, `pivot`, `report` |
| Library | `utils_word_frequency.py` (paging, parsing, merge, coverage, bands, pivot) |
| Ladder | `data/word_bands/band_definition_cov-2026-12.csv` (+ `-speech`), committed |
| Serving | `utils_dictionary._load_word_bands` / `_band_for`, called from `_enrich_entry` |
| Tests | `test_word_frequency.py`, `test_word_levels.py` (35 tests) |

Data in the pilot database:

| Register | Corpus | Entries | Tokens |
|---|---|---|---|
| spoken_film | `preloaded/OS_fr` | 20,000 | 462.7 M |
| web | `preloaded/frwac1_1_ws` | 20,000 | 1.33 B |
| platform | 3,000 videos from `subs_l2` | 122,167 | 4.76 M |

Merged: 135,463 `lemma+POS` entries at weights **0.30 spoken / 0.50 platform / 0.20 web**. The evidence
policy (§4) drops 89,394 thin platform-only entries, leaving **46,069 banded entries**. The ladder is
calibrated on **dictionary heads** with a doubling progression (250 / 500 / 1,000 / 2,000 / 4,000 /
8,000 / 16,000, scaled to each language's reachable heads) and stored per language; band 7 is bounded
at the last boundary, so the corpus tail is unclassified rather than C2. French vocabulary
distribution: **236 / 237 / 484 / 970 / 1,940 / 3,905 / 7,764** heads (cumulative ~15.5 k). Proper
nouns, letters, symbols and abbreviations get no level. The pivot gate passes on `spoken_film` across
en/fr/de/es/it/pt (Spearman 0.81–0.88, 96–98 % within ±1 on 46 concepts).

Serving contract (verified live): `POST /dictionary/lookup {"text":"cuillère","l1":"en","l2":"fr"}`
returns `levels: [{scale: "cefr", value: "B2", numeric: 5, basis: "provisional", source:
"cov-2026-12"}]`, `frequencyLevel: 5`, `levelBasis: "provisional"`. A lemma's POS rows are collapsed to
its easiest band; languages without a `word_band` slice fall back to the Zipf path.

**Targeted backfill.** `backfill` closes the coverage gap without falling back to the Zipf ruler. It
lemmatizes each unbanded head: if the lemma already has a band, the head inherits it (no network
call); otherwise it resolves the lemma with batched wordlist queries — the `lemma` attribute first,
then the lowercased surface attribute (`lc`) for forms the lemma query misses. Rows are written to
`word_band` with `source = 'lemma' | 'targeted'`.

**Failure handling.** Sketch Engine responses are classified: 401/403 is `SketchAuthError` (no retry;
the operator is told to check the key/subscription), 429/5xx/timeouts retry with exponential backoff
and become `SketchTransientError`, and a rejected request (unknown corpus, bad parameter) is
`SketchRequestError`. `fetch` exits 3 or 4 without writing a partial register; `backfill` aborts
without writing on auth and after three consecutive transient failures; `rollout` aborts on auth but
skips a language whose corpus does not exist.

**Rollout.** `rollout` fetches and bands a language list (or `--all`), skipping registers that already
meet the target. Spoken corpora fall back to the `preloaded/OS_<code>` convention; web corpora are
never guessed. `--dry-run` lists the plan.

Current gaps after the first rollout (2026-12-05):

- Platform registers are still based on video samples. The full-catalog pass must both replace those
  samples and add the six remaining model-supported languages (`fi`, `mk`, `uk`, `hr`, `el`, `nb`).
- The broad spoken rollout is complete where OpenSubtitles passes the evidence guard, but `hy`, `hi`,
  `ta` and `ur` still have no bands. Their catalog alternatives and Zipf coverage are inventoried in
  [§Remaining work](#remaining-work-as-of-2026-12-05); these are pending corpus-validation tasks, not
  languages with no possible data path.
- Only `fr`, `en` and `de` have a web register. Other banded languages use spoken + platform, or a
  single usable register where that is all the evidence supports.

## Why frequency is not a level — and what that means here

Verified against the 27k French wordfreq list:

| Word | Zipf | Frequency band | Curriculum reality |
|---|---|---|---|
| `gouvernement` | 5.46 | A1 | B1+ |
| `néanmoins` | 4.74 | B1 | B2/C1 |
| `boulangerie` | 3.83 | C1 | A2/B1 |
| `cuillère` | 3.80 | C1 | A1/A2 |
| `parapluie` | — | no level | A1 |

Concrete everyday vocabulary is under-represented in adult corpora, so it is rated too hard; abstract
and news vocabulary is over-represented, so it is rated too easy. A conversational corpus alone does
not fix this either: even OpenSubtitles puts `bread` and `spoon` outside its top 1,000 lemmas in every
language tested (see §Cross-language consistency). Only curriculum materials reorder `cuillère`.

**Therefore**: the badge keeps its labels, but for every language except `zh` and the handpicked `ru`
A1/A2 slice the label is an **inference** from frequency data — recorded as `provisional` — not a
curriculum placement. The rest of this spec is about making that inference as defensible as the data
allows: better inputs, comparable bands, and provenance so nobody has to guess which is which.

## Scope

### In scope

- Per-register frequency tables for every L2 with a usable corpus, at `lemma+POS` granularity, with
  `tokens`, per-million, `docfreq`, dispersion and rank stored **per register**.
- Three registers: spoken/film (OpenSubtitles), platform (our own video subtitles), web.
- Band definitions based on **cumulative token coverage**, versioned and per-language, so French and
  Turkish produce comparable bands.
- A concept pivot that maps each language's band boundaries onto a common scale, used to flag
  inconsistencies (not to validate a level). The inventory seeds 47 concepts; the target is ~500.
- Provenance and state (`curriculum` / `provisional` / `none`) on every level we serve, so a
  curriculum level and an inferred band are distinguishable in the API and in exports.
- Labelling: the dictionary card keeps its seven CEFR-shaped labels. The band *is* the displayed
  level; what the API adds is the basis (`curriculum` or `provisional`) and the source id.

### Out of scope

- Video/content difficulty (ARCH-033) — unchanged.
- Any user proficiency placement or exam prediction.
- Translating definitions; this is about frequency data and band labels, not sense content.
- **Curriculum sourcing, licensing, the ordinal model and the level gold set** — deferred (§Deferred).

## Data model

### Where the data lives

| Artifact | Location | Committed? |
|---|---|---|
| `word_frequency` / `band_definition` rows | `zerotohero-python-server/data/word_frequency.db` (SQLite) | no — built |
| Ladder source of truth | `zerotohero-python-server/data/word_bands/band_definition_<version>.csv` plus per-language `…_<lang>.csv` and `…-speech.csv` | yes, in the Python repo |
| Serving band table (pruned) — added by SPEC-137 D9 | `zerotohero-python-server/data/word_bands/serving_band_<ladder>_<lang>.csv` | yes, in the Python repo (39 files, 433,517 rows, 16.0 MB) |
| Zipf fallback lists | `zerotohero-python-server/data/frequency-lists/zipf_frequency_list_<code>.csv` | yes, in the Python repo |
| Concept inventory (pivot gate) | `zerotohero-python-server/data/word_pivot/concepts.csv` | yes, in the Python repo |
| Ingestion substrate — the "raw data" | Sketch Engine corpus API (licensed, remote) and Supabase `youtube_videos.subs_l2`, read during ingestion only | n/a — not persisted as files |
| Platform checkpoint (resume state) | `zerotohero-python-server/data/word_frequency/{lang}/platform.checkpoint.json`, deleted after a successful save | no — gitignored |

**Only the inputs are version-tracked; the counts are not** — amended 2026-12-10 for the *serving*
population. The 41 ladder CSVs
(`band_definition_cov-2026-12.csv`, one per banded language, and `-speech`), the 42 Zipf lists and
`word_pivot/concepts.csv` are committed in the Python server repo. The frequency counts are not:
`fetch` pages Sketch Engine and writes the records straight into `word_frequency` / `corpus_stats`, and
`platform` counts `subs_l2` directly from Supabase, so **no per-register CSV exists** — the
`data/word_frequency/{lang}/` path holds only the platform checkpoint, and the counts themselves live
only in the built SQLite database. A checkout without `data/word_frequency.db` therefore either rebuilds
it (needs the Sketch Engine key/subscription, Supabase access and the spaCy models — §Implementation
plan P7) or receives the built file (§Production rollout). Everything derived — the `.db`, its
`.bak-*` / `.new` siblings and `word_pivot/report_*.json` — is gitignored.

**Amendment (2026-12-10, [SPEC-137](137-offline-word-frequency-bands.md) D9): the serving population is
now version-tracked too.** A pruned `serving_band_<ladder>_<lang>.csv` per language (the `word_band`
rows serving actually consumes: easiest band per lemma, dictionary headwords only, ~433 k rows /
16.0 MB total) is committed so the serving band table and the offline band sidecar can be rebuilt from a
clean clone without Sketch Engine or Supabase. Corpus ingestion stays external; only the serving output
is tracked, and a reband becomes a reviewable CSV diff. The full 3.37 M-row ingestion evidence remains
out of git by design.

**Not Supabase.** Everything here is derived, static, and read on every dictionary lookup — and that
lookup already runs in the Flask process against a local SQLite file (`data/dictionaries.db`, opened
`mode=ro` by `utils_dictionary.py`). Putting ~3.5 M rows in Postgres would add a network hop to each
lookup, a migration and an RLS surface, for no benefit. The only Supabase access is the ingestion read
of `subs_l2`.

**Not inside `dictionaries.db`.** That file is 1.5 GB and is rebuilt by `import_dict_to_sqlite.py`;
word frequency has a different refresh cadence (corpora change monthly, dictionaries rarely) and wants
an atomic rebuild: write `word_frequency.db.tmp`, then `os.replace`. The loader opens it as a second
read-only connection. If the two-file split ever gets in the way, the tables can move without an API
change because `utils_dictionary` hides the path.

**The ladder is config, not data.** It is committed as a small CSV next to `data/frequency-lists/`
(42 CSVs already live there) and loaded into `band_definition` at build time. The monorepo ignores the
whole Python server directory (AGENTS.md), so that commit belongs in the Python server repo.

Volume: ~59 languages × 3 registers × 20,000 entries ≈ 3.5 M rows, roughly 0.5 GB with indexes. Built
by a new `import_word_frequency.py`; nothing is migrated in place.

### Tables

These live in `word_frequency.db`:

```sql
word_frequency (
  lang         text    not null,   -- ISO 639-1 as used by the frequency CSVs
  register     text    not null,   -- 'spoken_film' | 'platform' | 'web'
  corpname     text    not null,   -- source identifier, e.g. 'preloaded/OS_fr', 'platform/fr'
  entry        text    not null,   -- lemma+POS key, e.g. 'être-v'
  lemma        text    not null,
  pos          text    not null,   -- mapped to our part_of_speech, not the corpus tagset
  tokens       bigint  not null,   -- raw count
  per_million  real    not null,
  docfreq      bigint,             -- document frequency where the source reports it
  dispersion   real,               -- document-coverage proxy (docfreq / total docs):
                                   -- the API exposes no per-document counts, so
                                   -- Carroll's D cannot be computed directly
  rank         integer not null,   -- rank within (lang, register, corpname)
  fetched_at   timestamptz not null,
  primary key (lang, register, corpname, entry)
);
```

Rules:

- **Never merge registers before computing `docfreq`/`dispersion`.** Both are corpus-local statistics;
  a merged number is meaningless. Merge at query time, with explicit weights.
- `entry` is `lemma+POS` because that is the shape CEFRLex resources use and the granularity SPEC-124's
  successor will need. `lemma` and `pos` are stored separately for joins and for clients that ignore POS.
- A band is reproducible from the database: `word_frequency` rows + the committed ladder CSV + the
  `band_run` row (registers, renormalised weights, merged count). The merged list itself is never
  materialised.
- A `band_definition` table records the coverage ladder used, so a band number is reproducible. It is
  loaded from the committed CSV (see §Where the data lives); the CSV is the source of truth and the
  table is the serving copy:

```sql
band_definition (
  lang            text not null,     -- or '*' for the default ladder
  version         text not null,     -- e.g. 'cov-2026-12'
  band            integer not null,  -- 1..7
  coverage_target real not null,     -- cumulative token share, e.g. 0.578 (band 1 ends at 57.8 %)
  primary key (lang, version, band)
);

corpus_stats (
  lang, register, corpname,
  total_tokens, total_docs, entries, pages, fetched_at,
  primary key (lang, register, corpname)
);

band_run (
  lang, version,
  registers       text not null,     -- e.g. 'spoken_film,platform,web'
  weights         text not null,     -- JSON of the *renormalised* weights actually used
  evidence_policy text,              -- JSON of the thresholds applied
  merged_entries  integer not null,
  ladder_path    text,
  created_at     text not null,
  primary key (lang, version)
);
```

The provenance fields from the original scope stay, because `zh`/`ru` still need them and because
`provisional` has to be recorded, not inferred: `level_source` on each dictionary table
(a `level_sources.id`) and a `level_sources` table (`id`, `language`, `name`, `version`, `url`,
`license`, `redistributable`, `ingested_at`, `notes`). `NULL` `level_source` means frequency-derived.

## Pipeline

### 1. Registers and corpus selection

Register is **not** a query parameter in Sketch Engine — it is a choice of corpus, one `corpname` per
request. Maintain an explicit per-language register map; **do not derive it from the corpus `tags`**,
which are unreliable here (`preloaded/OS_fr` is tagged `non_web, specialized`, not `spoken`;
`spoken` is used for ParlaTalk/CHILDES/RapCor).

| Register | Source | Notes |
|---|---|---|
| `spoken_film` | `preloaded/OS_<code>` | 60 corpora / **59 languages** in the cached list; aligned with 49–59 languages |
| `web` | explicit per-language web corpus | broad, high-volume; prefer `main` access over `trial` when both are usable. French is fixed to `preloaded/frwac1_1_ws` by the decision below; never substitute a larger corpus by naming convention alone |
| `platform` | our own `youtube_videos.subs_l2` | the register learners actually consume; see §2 |

Exactly three registers — no optional fourth/fifth (decided 2026-12-04). Each extra corpus costs a
full fetch round and adds a noisy dispersion estimate, and the band definition only needs enough
register spread to separate "what you hear" from "what you read". A language need not have all three:
weights are renormalised over the usable registers it actually has.

#### French web register: frWaC, not frTenTen

**Decision (2026-12-05): frWaC is good enough and is the production choice for `cov-2026-12`.** This
is a deliberate depth/cost trade-off, not a temporary pilot shortcut.

| | frWaC | frTenTen23 |
|---|---|---|
| Catalog corpus | `preloaded/frwac1_1_ws` (`French Web 2010`) | `preloaded/frtenten22_fl3` (`French Web 2023`) |
| Collection | French websites from the `.fr` domain, seeded with medium-frequency *Le Monde Diplomatique* words and basic French vocabulary | Broad Internet crawl from 2022–2023, including European, Canadian and African French, with spam/poor-quality domains filtered |
| Size | 1.33 B words / 1.63 B tokens | About 23 B words / 27 B tokens; the exact count is release-dependent |
| Annotation | TreeTagger lemmas and POS | FreeLing lemmas and POS; genre/topic metadata on a subset |
| Measured `wlmaxfreq` cost | ~3 s per 1,000-entry page | ~3 min per page, ~1 h for 20 k entries |

Sources: Sketch Engine's [frWaC corpus description](https://www.sketchengine.eu/frwac-french-corpus/)
and [frTenTen corpus description](https://www.sketchengine.eu/frtenten-french-corpus/). The frWaC size
is the rollout catalog value; frTenTen is rounded because Sketch Engine publishes multiple revisions.

For this pipeline the required output is a 20 k-entry web register with lemma/POS and document
frequency, not an exhaustive web lexicon. frWaC already provides that at billion-word scale and at
about one sixtieth of the measured paging time. The larger, newer and more varied frTenTen crawl would
be useful for a future corpus study, but its extra depth does not justify another fetch and reband for
this version. Revisit only if band validation shows a concrete frWaC sampling bias, not merely because
a larger corpus exists.

### 2. Fetching — the 1,000-item cap

Preloaded-corpus wordlists are capped at 1,000 visible items per request (`wllimit: 1000`), and
`wlpage > 1` returns an empty page. `wlmaxfreq` works and still reports the true `total`, so page by
walking the frequency axis down: request the top 1,000 items with `freq <=` the previous page's
minimum, dedupe, repeat. Query `<=` (not `<`) so a tie group at the boundary is re-fetched and deduped
rather than dropped. Each page yields ~1,000 new entries when no tie group exceeds a page. **Fetch
depth is set by the top band boundary, not by the test sample**: C2 lands around 16,000–20,000 lemmas
(§5), so budget ~20 pages per corpus, not the 11 that produced a 10,000-row test list.

```
GET /bonito/run.cgi/wordlist
  ?corpname=preloaded/OS_fr
  &wlattr=lempos          # lemma+POS in one key ('être-v', 'le-x')
  &wlpat=.*
  &wlminfreq=1
  &wlmaxitems=1000
  &wlnums=docf            # document frequency in the same call
  &wlsort=frq
  &format=json
  [&wlmaxfreq=<min freq of previous page>]
```

Observed cost: ~2–4 s per 1,000 on OpenSubtitles (~460 M tokens) and ~3 s on frWaC. An initial
frTenTen page took ~25 s, but sustained `wlmaxfreq` paging on the ~23 B-word corpus cost ~3 min/page;
the 20 k budget is therefore ~1 h, which is why frTenTen is not used. The Flask `/sketch-engine-proxy`
has a 30 s upstream timeout, so large web-register jobs must not go through it as-is; run the batch job
directly with the key from `.env` or use a dedicated endpoint with an appropriate timeout.

The `platform` register is not a Sketch Engine query: select `youtube_id, subs_l2` from
`youtube_videos` where `l2 = <code>` and `subs_l2` is not empty, replay each row through
`lemmatize_video(video, code, video_id)`, and aggregate `(lemma, pos)` counts plus per-video document
frequency. `subs_ngram_tsv` is a tsvector of 1–2 character tokens for `/subs-search` — it has **no
counts** and cannot be aggregated.

### 3. Cleaning and lemma folding

Entry key is `(lemma, POS)`, lowercase, with a proper-noun flag taken from a case-sensitive pass.
Universal order: NFC → strip zero-width/mojibake → drop digits, punctuation-only and single letters
*unless they are real words* (`à`, `a`, `y`, `I`) → case-fold → flag proper nouns → keep MWEs in a
separate table (they must not leak into single-token lookup) → compute dispersion.

Per-language traps that change counts:

| Group | Fold to | Watch out |
|---|---|---|
| fr/es/it/pt/de/nl/en | infinitive, masc-sg adjective, singular noun | plural-only lemmas (`gens`, `ciseaux`, it `soldi`); elisions (`l'`, `d'`, `qu'`) must attach to the host; contract the `du/des/au`, `del/al` policy explicitly; Sketch Engine emits `de+les` artifacts in its lemma list that must not ship |
| ru/pl/cs/sk/sl/hr/bs/uk/bg | morphological lemma, aspect pairs separate | never snowball stems for leveling — they change meaning |
| zh | word, not character; no lemmatisation | segmentation; simplified↔traditional; HSK stays canonical |
| ja/ko | MeCab / mecab-ko dictionary form | normalise width/katakana; keep POS |
| ar/he | unvocalised lemma, strip definite article | root vs lemma is a product decision (roots break lookup) |
| tr/fi/hu | real analysers (Zemberek/Omorfi/emMorph) | agglutination explodes the form inventory |
| th/vi | proper word segmenter | Thai has no spaces; Vietnamese compounds span syllables |

Also store the **form coverage** of each lemma (the share of its tokens held by its most frequent
surface form). A lemma above ~90 % is a plural-only or defective paradigm and needs a display rule,
not blind folding.

### 4. Dispersion, document frequency, rank

Replace the raw Zipf lookup with, per register: `tokens`, `per_million`, `docfreq`, dispersion
(Carroll et al. 1971, the `U = (1/Nk)[RFL·D + (1−D)·fmin]` form used by FLELex/SVALex), and `rank`.
A word that is frequent in three videos and absent everywhere else must not rank as core vocabulary.
Assign no band to an entry that fails both a minimum token count and a minimum document frequency;
mark it unbanded rather than guessing.

### 5. Bands by coverage

#### What cumulative token coverage means

Sort a language's merged frequency list from most to least frequent. At any rank *N*, **cumulative
token coverage** is the share of all corpus tokens accounted for by the top *N* lemmas:

```
coverage(N) = (tokens_1 + tokens_2 + … + tokens_N) / total_tokens
```

It rises from 0 to 1 and then saturates: a few hundred lemmas cover most of what anyone says. Measured
on French OpenSubtitles (462.7 M tokens, 746,696 distinct lemmas, 2026-12-04):

| rank N | lemma at rank N | cumulative coverage |
|---|---|---|
| 10 | `ne` | 31.4 % |
| 50 | `sur` | 57.7 % |
| 100 | `peu` | 66.0 % |
| 250 | `super` | 75.2 % |
| 500 | `frapper` | 80.8 % |
| 1,000 | `douleur` | 85.8 % |
| 2,000 | `street` | 90.1 % |
| 4,000 | `district` | 93.6 % |
| 8,000 | `katrina` | 96.2 % |
| 10,000 | `amorcer` | 96.8 % |

#### What a ladder is

A **coverage ladder** is one coverage target per band. For a language, find the rank at which each
target is first reached; that rank is the band boundary. Band *N* is the lemmas between the previous
boundary and this one. The ladder is not a word list — it is the rule that turns a ranked list into
seven buckets.

Using coverage rather than a fixed rank is what makes bands comparable: "the top 500 lemmas" is a
different amount of language in French and Turkish, while "the lemmas covering 80 % of what you hear"
is the same claim in both.

#### The ladder is a knob, and it is not linear

Because coverage saturates, equal steps in coverage produce very unequal band sizes. The placeholder
ladder 60/70/78/85/90/94/97 % lands on French subtitles at:

| target | lemmas needed |
|---|---|
| 60 % | 60 |
| 70 % | 143 |
| 78 % | 351 |
| 85 % | 887 |
| 90 % | 1,952 |
| 94 % | 4,346 |
| 97 % | > 10,000 (not reached in the sample) |

That is not curriculum-shaped: the first band would hold 60 lemmas, and the last would not fit in the
10,000 fetched, so the ladder is calibrated on **dictionary heads** instead, with a doubling progression:

| band | target heads | coverage at that rank (fr) |
|---|---|---|
| Pre-A1 | 250 | 65.1 % |
| A1 | 500 | 70.9 % |
| A2 | 1,000 | 77.1 % |
| B1 | 2,000 | 83.1 % |
| B2 | 4,000 | 88.4 % |
| C1 | 8,000 | 92.7 % |
| C2 | 16,000 | 95.9 % |

The coverage column is the **calibration output**: `calibrate --basis dictionary` walks the merged list
counting distinct dictionary heads and records the coverage where each cumulative head target is
reached. Corpus-entry counting produced the "sudden 16 k C2" — a full lexicon has a long tail that all
landed in the last band.

**Decision (2026-12-04, revised)**: three rules keep the scale meaningful:

1. **Dictionary-head calibration** with the doubling targets above; a language with fewer reachable
   heads scales the targets down to its own population instead of collapsing into one band.
2. **Band 7 is bounded**: entries past the last boundary get no band. They are not "more than C2"; they
   are outside the scale. The tail is not folded into the last band.
3. **No implicit runtime Zipf fallback for a language that has bands.** The Zipf ruler is a different
   scale and must not silently relabel exactly the tail the bands leave unclassified. The explicit,
   learned `zipf-mapped` write in [§Zipf-mapped tail](#zipf-mapped-tail) is the only exception; heads
   it cannot map stay unclassified. Languages without a band table keep the legacy runtime fallback.

Per-language ladders (`band_definition_<version>_<lang>.csv`) follow from (1): the same doubling shape for
every language, at that language's own coverage values. Cross-language band equality is therefore
approximate in coverage terms and exact in shape.

Implementation details:

- Merge the three registers with the per-language weights recorded in `band_run` (default 0.5
  platform, 0.3 spoken_film, 0.2 web, renormalised over the registers a language actually has).
- Compute `coverage(N)` over the merged list; record the rank at each target.
- Assign band *N* to entries in `(rank_{N-1}, rank_N]`.
- Entries beyond the last boundary receive no fetched band; they are not "more than C2" and are not
  folded into band 7. A dictionary head can subsequently acquire a `lemma`, `targeted` or evidenced
  `zipf-mapped` row, but the runtime never guesses a label from the raw Zipf ruler.
- The ladder is versioned. A new version re-bands every word, so it gets a changelog and a "bands
  changed" note in the release.

## Cross-language consistency (concept pivot)

Purpose: catch ordering errors and keep bands comparable across languages. It is **not** a level
model and must not be described as one.

1. **Concept inventory**: ~500 concepts (Swadesh-200 plus everyday concrete concepts), each mapped to a
   *set* of `(lemma, POS)` per language — never a single translation.
2. **Score each concept** per language from the same register (OpenSubtitles for all languages, so
   genre is held constant), summing over the concept's lemmas.
3. **Fit a per-language isotonic mapping** from concept rank to a common scale; apply it to band
   boundaries.
4. **Gate**: held-out concepts must reach Spearman ≥ 0.8 across language pairs and stay within ±1 band.
   A language that fails is a pipeline bug (tokenizer, lemma coverage), not a linguistic fact.

Measured on six OpenSubtitles languages (top-1,000 lemmas), and why single-word checks mislead:

| concept | en | de | es | it | pt | fr |
|---|---|---|---|---|---|---|
| water | 378 | 404 | 318 | 421 | 325 | 341 |
| bread | >1k | >1k | >1k | >1k | >1k | >1k |
| spoon | >1k | >1k | >1k | >1k | >1k | >1k |
| child | 253 | 129 | 150 | 225 | 269 | 158 |

- `water` is stable (318–421) and is therefore a useful **smoke test** that a language's pipeline is
  not broken — not a calibration method.
- `bread`/`spoon` are outside the top 1,000 everywhere, which is the coverage problem this spec cannot
  solve (see §Deferred).
- Synonym/POS choice dominates: swapping it `denaro`→`amare` for money/love moved the en–it Spearman
  from **+0.30 to +0.86**. The mapping table is where the noise lives.

## States and provenance

Every L2 has an explicit state:

| State | Meaning | What is shown |
|---|---|---|
| `curriculum` | A real curriculum source backs the individual level (`zh` HSK; `ru` handpicked A1/A2) | The same CEFR/JLPT/HSK label, with provenance |
| `provisional` | A band inferred from frequency data (this spec) | The same seven CEFR-shaped labels; the inference is recorded, not hidden |
| `none` | No data | Nothing |

Rules:

- Canonical beats frequency. When both exist, `levels` is the curriculum level and the band is only
  the fallback for entries the source does not cover.
- Every served level carries `basis` (`curriculum` | `provisional`) and `source`;
  `level_source = NULL` means frequency-derived.
- `provisional` changes provenance, not presentation: the card label stays the same, and the API/exports
  keep the distinction so support, legal and the offline export can act on it.
- **Non-vocabulary heads get no level.** Proper nouns, single letters, symbols and abbreviations
  (`Jean`, `E`, `X`, `Mo`, `TTC`) are frequent tokens but not vocabulary a learner studies; they are
  filtered by `part_of_speech`/definitions and head length.
- **No implicit Zipf fallback for a banded language.** Heads with no fetched, backfilled or explicitly
  Zipf-mapped row are unclassified (`levels: null`); the legacy runtime fallback exists only for
  languages with no band table.
- **`source` records provenance**: `cov-2026-12` (fetched), `lemma`, `targeted`, or `zipf-mapped`.
- **As-built note (2026-12-10) — no `redistributable` gate ships today.** The `level_sources` table and
  `redistributable` flag described in §Data model are not implemented in the server; every served band
  is corpus-derived, so there is nothing to filter yet. The `basis`/`source` strings above are the
  provenance the offline export actually carries.
- **A downloaded dictionary carries a frozen band snapshot.** `/dictionary/download` enriches each entry
  at export time, so its `levels`/`frequencyLevel` are a point-in-time copy, not current data. The
  mobile client treats them as informational and overlays a versioned per-language band sidecar before
  display, so a reband costs a small sidecar refresh instead of a 17–46 MB dictionary re-download — see
  [SPEC-137](137-offline-word-frequency-bands.md).

## Zipf-mapped tail

A head that no register covers has no band, and the serving contract deliberately does not fall back to
the Zipf ruler (a different scale). That left **2,650 of the 16,750 scored French heads (15.8 %)** without
a badge. The tail is not uniform: **425** of them are inflected or variant dictionary entries
(`autorise` = *first/third-person singular of autoriser*, `règlementation` = *alternative form of
réglementation*), which must never get a band of their own — the lemma carries it.

**Inflection filter.** `is_inflected_definition` matches the first definition against
`first/third-person`, `past participle of`, `feminine singular of`, `plural of`, `alternative form of`,
`obsolete/archaic form of`, `gerund of`, … Those heads are excluded from the calibration head
population, the backfill, the Word List index and the badge.

**The map.** `map-zipf` learns the relationship from the heads that *do* have both a band and a wordfreq
Zipf score: for each Zipf level it takes the modal band, then forces the result monotone (a rarer level
cannot map to an easier band). The map is stored in `zipf_band_map` and applied by writing `word_band`
rows with `source = 'zipf-mapped'`, so the band, the Word List and the exports all see them. The served
level carries the row's own source, so a mapped word is distinguishable from a counted one.

French map: `{1:1, 2:2, 3:4, 4:5, 5:6, 6:7, 7:7}`; **2,105 heads** mapped. Effect on the Word List: C2
grew from 8,384 to 9,227; `cathédral`/`recroître` → C1, `sexer`/`légiférer` → C2, all with
`source: zipf-mapped`; `autorise`/`déborde`/`incorporé` stay unclassified. The same command ran for every
banded language (~60 k heads), each with its own learned map.

**Residual — closed (accepted evidence/metadata floor).** The completed rollout report leaves roughly
120 scored French heads unclassified. This is not a request for another indiscriminate backfill. The
residual contains heads for which the available evidence still cannot justify a band:

- **Dictionary metadata leaks non-vocabulary.** Some proper names, for example `nicol`, are not tagged
  as `name` and have no definition that identifies them as such. The automatic POS/definition filter
  therefore cannot distinguish them from learner vocabulary. Assigning a frequency badge would make
  that metadata error visible as a second, false “vocabulary level” claim.
- **The evidence runs out.** A head can miss the fetched C2 boundary, receive no usable targeted count,
  and have no evidenced Zipf-level-to-band mapping. The map is learned only from bands actually
  observed at a Zipf level; it must not invent a mapping for an unattested level or force every rare
  head into C2.

Those heads deliberately serve `levels: null`. The separate inflected/variant exclusions above are also
intentional: the lemma, not the inflected dictionary row, carries the band. **No further French residual
backfill is planned for `cov-2026-12`.** A later full-catalog rebuild can supply new evidence and change
the count naturally, but manually guessing labels to make the residual zero is out of scope.

## Implementation plan

- **P1 — Schema + fetcher. ✅** `word_frequency`, `corpus_stats`, `band_definition`, `word_band`;
  20 k entries for `spoken_film` and `web` with the tie-safe paging walk.
- **P2 — Platform pipeline. ✅ code / ⏳ full data.** The cache-aware batch job over
  `youtube_videos.subs_l2`, including per-video document frequency, is implemented and sampled.
  Sampling is not rollout completion; the full-catalog work is P7.
- **P3 — Bands. ✅** Coverage ladder, calibration, merge weights, the evidence policy and band
  assignment are implemented and recorded (`band_run`).
- **P4 — Pivot + gate. ✅** 47-concept inventory, Spearman/±1 gate and isotonic fit; passes for six
  languages on the spoken register. Per-language ladder shape is additionally validated on
  `fr`/`es`/`tr`/`ja`/`vi`; there is no outstanding single-ladder freeze task.
- **P5 — Serve and close the French tail. ✅** Bands are served with `basis`/`source`/`levelBasis`;
  the card label is unchanged; the Russian precedence bug and the `ja`/`ko` exam metadata are fixed.
  Scored-population backfill, lemma inheritance and the evidenced Zipf map are complete. The residual
  unclassified class is accepted and documented rather than chased to zero.
- **P6 — Usable-register rollout. ✅ command / ⏳ execution.** `rollout` fetches and bands languages,
  skipping existing registers and aborting cleanly on auth failures. Finish every language with a
  **usable register pair** to the C2 boundary. The web register exists only for `fr`, `en` and `de`;
  the normal pair elsewhere is spoken + platform, so a third web fetch is not a rollout prerequisite.
  Single-register languages are explicit exceptions recorded in P9, not failed three-register runs;
  P8 covers the four low-resource languages that do not yet have any bands.
- **P7 — Full platform catalog and reband. 🔄 (ingestion complete for 13 languages; large languages running)**
  1. Process **every video with usable `subs_l2`**, without a sample cap, for every language with a
     dedicated lemmatizer (`lemmatize_spacy`, `lemmatize_simple`, or a language-specific engine).
     Replace the existing sample registers and add the missing ones: `fi`, `mk`, `uk`, `hr`, `el`,
     `nb`/`no`, `lt`, `tr`, `vi`, `ar`, `fa`, `bg`, `cs`, `hu`, `is`, `lv`, `sk`, `sl`, `ms`, `hy`,
     and `id`. Languages whose only engine is `lemmatize_fallback` are excluded from platform
     ingestion because surface-form "lemmas" are not corpus lemmatization. This is a local
     Supabase + spaCy data operation and consumes no Sketch Engine quota.
  2. Record per-language videos processed, cache hits, failures, tokens and document counts so
     “full catalog” is auditable; retry failures rather than silently treating a partial pass as full.
  3. Recalibrate and rebuild each language's bands, then rerun lemma/targeted backfill and `map-zipf`.
     Re-run the doubling-facet and pivot checks and evaluate the provisional 0.5 platform weight on the
     full evidence. Do not infer a weight change from the 3,000-video samples.
- **P8 — `hy` / `hi` / `ta` / `ur` recovery. ⏸ deferred (documented)**
  **Status 2026-12-05:** deferred. `hi`/`ta`/`ur` keep their existing spoken-only registers and are
  unbanded; `hy` has a usable platform register (840 videos) but its spoken corpus stays below the
  evidence guard and it has no Zipf list, so it remains unbanded.
  **Deferred 2026-12-05.** These four stay outside the shipped band table until a corpus probe is
  funded and run. The blocker is not a missing corpus — the catalog alternatives exist — but the
  combination of (a) an unvalidated corpus/tagset/`wlmaxfreq` behaviour, (b) no dedicated platform
  lemmatizer, so a web-only band table cannot be validated against the spoken register, and
  (c) Armenian's missing Zipf list. Guessing bands would repeat the exact failure this spec exists to
  remove. The steps below are the ready-to-run plan when P8 is resumed.
  1. Probe the alternative corpora inventoried in §Remaining work for actual read access,
     `lempos`/`lemma`/`lc`/`word` support, document frequency and sustainable `wlmaxfreq` paging.
     Catalog presence alone is not acceptance evidence.
  2. Map a validated broad web corpus explicitly as `web`, fetch it to the C2 boundary and calibrate a
     per-language ladder. A web-only language uses a renormalised 100 % web weight; do not relabel web
     or mixed OPUS text as `spoken_film`, and do not bypass the 1 M-word evidence guard silently.
  3. For `hi`, `ta` and `ur`, reuse the existing Zipf lists for the learned tail map after banding.
     For `hy`, first determine whether a usable Armenian Zipf list can be generated and imported; if
     not, ship only directly evidenced bands and leave the unmapped tail unclassified.
  4. Record the selected corpus or the concrete failed probe for each language. “No band yet” must not
     again be documented as “no corpus exists”.
- **P9 — Deploy and verify. ✅ (deployed 2026-12-05; large-language ingestion continues)**
  The rebuilt database was copied to the VPS (1.49 GB, quick_check ok, 39 banded languages), the
  previous file kept as a timestamped backup, and gunicorn restarted to clear the per-process band
  cache. Live verification: `cuillère` (fr) → B2/5, `Wasser` (de) → Pre-A1, `학생` (ko) → A2,
  `casa` (it) → Pre-A1, `вода` (ru) → A2, `mujer` (es) → Pre-A1, `livro` (pt) → A1, all
  `source: cov-2026-12`; `学生` (zh) → HSK curriculum, which correctly outranks the band.
  A serving bug found during verification was fixed and redeployed: the non-vocabulary filter
  rejected every one-character head, which had stripped levels from 9.3 % of banded Chinese lemmas
  and 6.9 % of Japanese (`水`, `人`, `学`); only single Latin letters are non-vocabulary now.
  Re-verified live: `水`/`人` (ja) → Pre-A1.
  A second deployment (1.69 GB) added the French and Polish full-catalog registers and corrected
  Croatian/Bosnian: their dictionary rows live under the Serbo-Croatian code `hbs`, so
  `_dictionary_heads` returned zero and calibration had silently produced synthetic 250/250/500
  bands. With the alias they calibrate on real heads (hr 202/208/415/844/1,996/5,713/22,903;
  bs 115/148/291/797/1,790/4,461/12,392). Those bands are stored but cannot be served yet because
  `hr`/`bs` have no dictionary rows at all — lookups for them fall through to LLM entries, which is
  a separate dictionary-coverage gap, not a banding one.
  A third deployment (2.11 GB, 1.65 M band rows) added Spanish, Portuguese, Swedish, Romanian,
  Ukrainian and Dutch full-catalog registers. 29 languages now have full-catalog registers and
  validated doubling bands (bg, ca, cs, da, el, es, fr, hr, hu, hy, id, is, it, ja, ko, lt, lv, mk,
  ms, nb, nl, pl, pt, ro, sk, sl, sv, uk, vi). Live checks across 14 languages return
  `source: cov-2026-12`, with Chinese correctly returning its HSK curriculum level.
  A fourth deployment (2.59 GB, 1.66 M band rows) added German and Russian, bringing the
  full-catalog set to 32 languages: bg, ca, cs, da, de, el, es, fi, fr, hr, hu, hy, id, is, it, ja,
  ko, lt, lv, mk, ms, nb, nl, pl, pt, ro, ru, sk, sl, sv, uk, vi. The full-catalog recalibration is
  visible in served output: German `Wasser` moved Pre-A1 → A1 and Russian `вода` → Pre-A1.
  Two data-integrity guards were added after real failures during the rollout: a run can no longer
  replace a larger register with a smaller one, and the heartbeat can no longer lower the audit
  figures (a stray restart had briefly rewritten Danish and Romanian as partial).
  A fifth deployment (2.76 GB) completed **English**: all 154,897 catalog videos were ingested across
  three ID shards (826,475 entries, 226 M tokens) and merged, giving English the exact
  250/250/500/1,000/2,000/4,000/8,000 ladder. 33 languages now have full-catalog registers and
  validated doubling bands. Remaining: Chinese (partial), and Turkish/Arabic/Persian, whose
  per-line engines run at 0.2–0.8 videos/sec and cannot finish a full catalog in a single session;
  `scripts/wf-finish-remaining.sh` resumes any of them.
  A sixth deployment (3.03 GB, 1.69 M band rows) completed **Chinese**: all 121,870 catalog videos
  across four merged ID shards (919,887 entries, 185 M tokens), giving it the exact
  250/250/500/1,000/2,000/4,000/8,000 ladder. Norwegian's full register (11,607 videos) was also
  added and rebanded. **34 languages now have full-catalog registers and validated doubling bands**;
  the only ones still short are Turkish, Arabic and Persian, whose per-line engines run at
  0.2–0.8 videos/sec. `scripts/wf-shard.sh <lang> <n>` shards and merges any language, and
  `scripts/wf-finish-remaining.sh` resumes it — both pin `arch -arm64`, because the default
  interpreter here is Rosetta x86_64 and cannot load the arm64 psycopg2 build (that mismatch made
  shard workers sit retrying forever with no rows read).
  A seventh deployment (3.11 GB, 1.75 M band rows) added **Arabic** (8,994 videos, 144,150 entries)
  and **Persian** (5,087 videos): **36 of 37 supported languages now have full-catalog registers and
  validated doubling bands.** Two throughput defects were found and fixed along the way:
  Arabic/Persian were re-running a full Hazm/Qalsadi pipeline per subtitle line, and
  `pronunciation=True` (a display-only field) dominated the cost — Persian went from 0.015 to
  ~19 videos/sec once that was removed and one call covered a whole video. A separate bug had
  `flush_pending` flattening 8 videos' lines into one call and slicing the result by line count,
  which misattributed tokens for engines that return a single concatenated list per video; those
  engines are now handled one video at a time.
  **Turkish is the only language still short** (300 of 28,562). Its Zeyrek analyzer enters a
  pathological search on some subtitle inputs that never returns; a stack dump showed it parked in
  `zeyrek.rulebasedanalyzer.search`, and the workaround that fixed the worst case (space-joining
  chunks, `dcdfa47`) still hits other videos. `scripts/wf-shard.sh tr N` limits the blast radius,
  but the analyzer itself needs a per-video subprocess with a hard kill, or a different Turkish
  lemmatizer. It is recorded rather than papered over.

  **Turkish resolution (2026-12-06).** The "hang" was diagnosed rather than worked around. Three
  findings: (1) `lemmatize_turkish` has **no pronunciation parameter**, so that lever does not apply
  to Turkish (it was a Persian/Arabic cost); (2) there is **no Turkish lemmatization cache** on this
  machine — neither `zeyrek-v2` per-line entries nor whole-video `lemmatized_subs/tur` — so the cache
  path has nothing to reuse and a cold pass must lemmatize everything; (3) the real cost is **video
  size, not a hang**: videos with >500 lines are 7 % of the catalog and consume 62 % of the time
  (7.3 s each), and a `SIGALRM` cannot interrupt Zeyrek's C analyzer, so an in-process timeout never
  fires and one huge video stalls the whole run. Capping lines was rejected — a 150-line cap costs
  60 % of tokens. `lemmatize_simple` is 34× faster but returns verb **stems** (`oku`, `git`, `gel`)
  where dictionary headwords are infinitives (`okumak`, `gitmek`), so it would not match lookups.
  The adopted fix is `scripts/tur_worker.py` + `scripts/tur_supervise.sh`: four ID shards, each in a
  child process the supervisor **SIGKILLs** when its checkpoint stops advancing, with the worker
  claiming each video *before* processing it so a kill skips that video instead of looping. Measured
  ~9.5 videos/sec across four shards versus 1–2 single-process, with zero watchdog kills needed in
  the steady state.

  **Turkish completed (2026-12-07).** All 28,562 catalog videos are now counted — 28,547 in the
  register (59,544 entries, 16.2 M tokens) with the exact 110/111/221/442/883/1,767/3,534 head
  ladder. Getting there needed three more fixes beyond the shard supervisor: `tur_finish.py` records
  the **explicit set of processed video ids** (counter-based tallies drifted across recycled
  processes, once counting the shared seed as work and once resetting it), seeds every shard with the
  same prior counts but tracks its own video slice, and accepts `--lo`/`--hi`/`--skip-ids` so a final
  sweep covered exactly the 5,330 uncovered videos without re-counting any. Verified after the merge:
  **0 of 28,562 videos missing**. The merge unions the id sets and takes the per-key maximum of the
  counts, because each state file already contains the shared prior.

## Acceptance criteria

- [x] `data/word_frequency.db` exists with per-register rows, `lemma+POS` keys, `docfreq` and a
      dispersion proxy; registers are not merged before those are computed; the file is gitignored and
      replaced per register on re-ingest.
- [x] 20,000-entry fetch verified with tie handling (page N+1 re-fetches the boundary group and
      dedupes); paging totals come from the unfiltered first page.
- [x] `band_definition` is versioned and reproducible; `band_run` records the registers and effective
      weights, and a missing ladder file now warns instead of silently using the default.
- [x] Platform register is derived from `subs_l2` via the lemmatizer (and its cache), not from
      `subs_ngram_tsv`.
- [x] The concept-pivot gate runs and records Spearman and ±1 results per language pair.
- [x] No CEFR label is removed or renamed for a `provisional` word; the API exposes `basis` and
      `source` for every served level.
- [x] Band sizes on the French pilot land at the calibrated cumulative dictionary-head targets
      (250 / 500 / 1,000 / 2,000 / 4,000 / 8,000 / 16,000, subject to the reachable-head population).
- [x] Russian stored levels survive enrichment (regression test).
- [x] ARCH-004 reflects the band model, the provenance fields and the precedence rule.
- [x] **Evidence policy**: platform-only entries below 5 tokens over 3 videos get no band; entries in
      a fetched web/spoken list always keep one.
- [x] **Bounded C2**: entries past the last boundary get no fetched band, and a banded language has
      no implicit runtime Zipf fallback; only an explicitly learned `zipf-mapped` row can cover the tail.
- [x] **Non-vocabulary filter**: proper nouns, letters, symbols and abbreviations get no level.
- [x] **Per-language doubling ladders** calibrated on dictionary heads; each language's bands double
      instead of collapsing into the last band.
- [x] **Zipf-mapped tail**: eligible uncovered heads get the modal band for their Zipf level (`source:
      zipf-mapped`), learned per language and forced monotone; unattested levels stay unclassified.
- [x] **Inflection filter**: inflected/variant heads never carry a band (the lemma does).
- [x] **French scored-population coverage closed**: lemma/targeted backfill handles the scored
      population, the evidenced Zipf map handles the eligible remainder, and inflected/variant heads
      plus the documented evidence/metadata residual stay unclassified by design (§Zipf-mapped tail).
- [x] Sketch Engine failure handling: auth aborts without partial writes, transient retries, request
      errors skip the corpus, and the rollout reports per language.
- [x] **Ladder question closed**: the common doubling shape is validated on `fr`/`es`, `tr`, `ja` and
      `vi`, and per-language ladders replace the proposed single frozen cross-language ladder.
- [ ] Every language with a **usable register pair** has both registers fetched to the C2 boundary
      (P6). Web is not required beyond `fr`/`en`/`de`; documented single-register exceptions do not
      block this criterion.
- [x] **Full platform ingestion — 37 of 37 languages.** Full-catalog registers and validated
      doubling bands exist for ar, bg, ca, cs, da, de, el, en, es, fa, fi, fr, hr, hu, hy, id, is,
      it, ja, ko, lt, lv, mk, ms, nb, nl, pl, pt, ro, ru, sk, sl, sv, uk, vi and zh. The 0.5 platform
      weight is now backed by the complete catalog for the three-register languages. Turkish, the
      last holdout, is complete (P7).
- [x] A reband reaches downloaded dictionaries **without** re-downloading the dictionary payload:
      the band sidecar ([SPEC-137](137-offline-word-frequency-bands.md)) is versioned and refreshed
      independently, and offline badges and the offline Word List read it.
- [ ] `hy`/`hi`/`ta`/`ur` each have either a validated corpus-to-bands rollout or a recorded failed
      probe; existing `hi`/`ta`/`ur` Zipf coverage is reused, and Armenian's missing Zipf list is
      explicitly resolved or left unmapped (P8). **Deferred** — see the P8 entry above; these four
      remain unbanded and the reason is recorded rather than guessed.

## Risks

- **A label can outrun its data.** Bands are descriptive, so `cuillère` may still land in the wrong
  band while the card shows the same CEFR-shaped label a curriculum level would show. Accepted as a
  product-continuity decision; `basis` and `source` keep it auditable.
- **Register skew.** OpenSubtitles is translated dialogue; the platform corpus is YouTube captions of
  uneven quality; the web corpus is adult written language. The weighted mix is a judgement, not a fact.
- **Sentence-level platform data.** Our subtitles are per-video CSV; document frequency is per video,
  which over-weights long videos unless capped.
- **Cost.** The remaining C2-depth register pairs and one full pass over ~600 k videos are substantial
  data operations. OpenSubtitles pages are ~2–4 s and frWaC ~3 s, while sustained paging on a large
  TenTen corpus can take minutes per page. The platform pass uses no Sketch Engine quota but does use
  local NLP compute and storage.
- **Mapped-tail confidence.** Bounded C2 prevents the corpus tail from becoming a catch-all, but a
  `zipf-mapped` band is still a learned modal inference rather than direct register evidence. The
  `source` field keeps that distinction visible; heads outside the learned map remain unclassified.
- **POS noise.** The corpus tags produce low-frequency POS variants (`eau` as "pronoun", `cuillère` as
  "verb"). Serving collapses to the easiest band per lemma, so badges are unaffected, but the table
  carries the noise.
- **Licensing of the output.** Sketch Engine corpora are licensed for use through the subscription;
  redistributing derived frequency tables in the app needs the same review as any corpus-derived data.

## Remaining work (as of 2026-12-05)

**Rollout snapshot**: 38 languages have a 20 k spoken register. The OpenSubtitles convention is covered
except `hy`, `hi`, `ta`, `ur` (below the evidence guard) and `zh` (not named `OS_zh`; Chinese retains
its canonical HSK levels). Corpora without `lempos` fall back through `lemma` → `lc` → `word`;
Norwegian maps to `OS_no`. Sixteen languages have platform samples; only `fr`, `en` and `de` have web.
No `word_band` rows exist yet for `hy`, `hi`, `ta` or `ur`.

**Validation** (production word-list facets — every band should roughly double):

| language | bands 1→7 |
|---|---|
| fr (Romance) | 250 / 250 / 501 / 999 / 1,984 / 3,965 / 7,866 |
| es (Romance) | 217 / 215 / 431 / 863 / 1,723 / 3,451 / 6,905 |
| tr (agglutinative) | 78 / 78 / 156 / 315 / 624 / 1,250 / 2,505 |
| ja (segmented) | 209 / 188 / 408 / 772 / 1,568 / 3,372 / 7,802 |
| vi (isolating) | 61 / 61 / 121 / 244 / 486 / 973 / 1,951 |

Each family doubles, which is what the per-language ladders are calibrated for. Absolute sizes scale
with the number of reachable heads for that language. This closes the old ladder-freeze question.

The outstanding execution is now explicit:

1. **P6:** finish C2-depth register pairs, without requiring a web corpus for every language.
2. **P7:** replace all platform samples with full-catalog registers, add `fi`, `mk`, `uk`, `hr`, `el`
   and `nb`, then recalibrate/reband and validate the 0.5 platform weight.
3. **P8:** probe and, where viable, ingest the low-resource alternatives below; resolve Armenian's
   missing Zipf list or explicitly ship without a Zipf-mapped tail.
4. **P9:** deploy the resulting database and verify the final coverage/provenance report.

The French residual is **not** remaining work: it is closed under the evidence policy in
[§Zipf-mapped tail](#zipf-mapped-tail).

### Low-resource corpus and Zipf inventory

The earlier “no path to bands” conclusion was too strong. The cached Sketch Engine catalog
(snapshot 2026-11-26, inspected 2026-12-05) contains the following alternatives. Sizes below are
**words**, because that is the catalog measure the importer stores as `total_tokens` and checks against
the 1 M guard. None of these alternatives has been fetched or validated yet.

| L2 | OpenSubtitles, excluded by the guard | Other catalog corpora (catalog words) | Zipf data actually present |
|---|---|---|---|
| `hy` | `OS_hy`: 24,216 | `hywiki20`: 51.35 M Wikipedia words, explicitly **not lemmatized/tagged**; `trends_hy`: 48.10 M news/web words | **No Armenian Zipf CSV**; 0 of 17,846 Armenian dictionary rows has a frequency |
| `hi` | `OS_hi`: 675,322 | `opus2_hi`: 0.855 M mixed-domain words (subtitles, medical and technical text), still below the guard; `hindiwac4`: 107.96 M; `hitenten13`: 351.29 M; `hitenten17_siv`: 1.228 B; `hitenten21_siv`: 792.40 M; `trends_hi`: 635.02 M | 26,604-entry CSV; 8,603 of 15,638 dictionary rows have a frequency |
| `ta` | `OS_ta`: 132,055 | `tamilwac`: 26.75 M; `tatenten21_rft`: 823.84 M; `trends_ta`: 126.20 M | 40,000-entry CSV; 2,143 of 4,446 dictionary rows have a frequency |
| `ur` | `OS_ur`: 229,947 | `urduwac`: 53.27 M; `urtenten18`: 245.66 M; `urtenten21_rft1`: 328.80 M; `trends_ur`: 110.58 M | 23,113-entry CSV; 2,571 of 4,323 dictionary rows have a frequency |

This inventory covers every distinct catalog corpus family above 1 M words for these languages, plus
OPUS Hindi because its 1.64 M **tokens** can make it look eligible even though its 0.855 M **words** do
not pass the current guard. The tiny CHILDES Tamil corpus (15,490 words) is not a viable substitute.

For P8, probe the broad WaC/TenTen candidates before Trends, whose news-only composition can skew core
vocabulary. Armenian requires an additional surface-form/lemmatization decision: `hywiki20` is explicitly
untagged, the generic Trends corpus still needs an attribute probe, and no Armenian Zipf list is currently
generated. None of the four has a supported platform spaCy lemmatizer, so a usable web corpus would produce
a **web-only** band table, not a platform register. The existing `hi`/`ta`/`ur` Zipf data can support
`map-zipf` after such a table exists.

## Production rollout

The code is committed; the database is not (gitignored). To ship what exists:

1. Push `zerotohero-python-server` to its GitLab remote **on the branch the host deploys** (the README
   documents `master` vs `end_result`; confirm which one runs).
2. Put `data/word_frequency.db` on the host: copy the built file (1.06 GB as of 2026-12-09) or rebuild
   it there with `import_word_frequency.py` (needs Supabase, the spaCy models and SE quota).
3. `data/word_bands/band_definition_cov-2026-12.csv` is committed and ships with the code.
4. Restart Flask/gunicorn so `_load_word_bands` reloads.
5. Verify: `POST /dictionary/lookup {"text":"cuillère","l1":"en","l2":"fr"}` →
   `basis: "provisional"`, `source: "cov-2026-12"`, `frequencyLevel: 5`.

### Restoring the database on a second development machine

The build machine is not the only place the file may live, but git cannot supply it (§Where the data
lives) and a rebuild needs the external inputs above. To match production from a checkout that has no
`data/word_frequency.db`:

1. Snapshot it **on the host** — do not copy the live file directly, gunicorn serves reads from it:
   `sqlite3 "file:data/word_frequency.db?mode=ro" ".backup /tmp/word_frequency.db.pull"`.
2. `scp pythonvps.zerotohero.ca:/tmp/word_frequency.db.pull zerotohero-python-server/data/word_frequency.db.incoming`
3. Verify before installing: the `sha256sum` matches on both ends, `sqlite3 … "PRAGMA quick_check;"` is
   `ok`, and the table counts agree (`word_frequency`, `word_band`, `corpus_stats`, distinct
   `word_band.lang`). Then `mv …/word_frequency.db.incoming …/word_frequency.db`; the destination is
   gitignored, so nothing is staged.
4. Smoke the serving path without starting Flask:
   `python3.10 -c "import utils_dictionary as ud; print(ud._band_for('fr','cuillère'), ud._band_source('fr','cuillère'))"`
   → `(5, 'cov-2026-12') fetched`; repeat for `('de','Wasser')` → `(2, 'cov-2026-12')` and
   `('tr','okumak')` → `(4, 'cov-2026-12')`.
5. Delete the remote temp file. The ladder CSVs arrive with the clone; `data/dictionaries.db` is a
   separate artifact; a fresh Flask process loads bands lazily on the first lookup per language.

Verified 2026-12-09: 1,064,660,992-byte file (SHA-256 `a1cdab8e…e90b7`), `quick_check` ok, 3,367,371
`word_frequency` / 1,784,022 `word_band` / 82 `corpus_stats` rows, 39 banded languages including `tr`;
the local `_band_for` results matched the host's live `cuillère`, `Wasser` and `okumak` responses.

Online clients need no change: the fields are additive and the badge label is unchanged. The mobile
**offline** path does need a change: downloaded dictionaries keep a frozen band snapshot, which the
client refreshes through the band sidecar defined in
[SPEC-137](137-offline-word-frequency-bands.md). That sidecar — not `_DICT_EXPORT_VERSION` — is the
reband delivery channel, so a reband neither rebuilds every export nor forces a dictionary re-download.

## Open questions

No open product decisions remain in the current SPEC-124 scope.

- The ladder question is resolved by per-language ladders and the `fr`/`es`/`tr`/`ja`/`vi` validation.
- frWaC is the accepted French web corpus; frTenTen is not a pending batch.
- The French residual is closed by the no-forced-label policy.
- Platform sampling is resolved by the requirement to process the full catalog. The 0.5 weight remains
  the configured input to P7 and is validated against the resulting full evidence; that measurement is
  a completion check, not a reason to continue sampling.

Corpus selection for `hy`/`hi`/`ta`/`ur` is an execution-time validation task (P8), not an unanswered
question about whether any corpus or Zipf data exists.

## Deferred — curriculum levels and the ordinal model

Recorded so the analysis is not repeated from scratch.

- **The CEFRLex family is the right shape but the wrong licence.** FLELex (fr, 777k-token corpus of
  textbooks and simplified readers, 14,236 TreeTagger lemmas), DAFlex (de), NT2Lex (nl, 461k tokens,
  17,743 entries + WordNet senses), SVALex/SweLLex (sv, receptive/productive), EFLLex (en) all publish
  per-level frequencies from CEFR-graded teaching materials. They are published under CC BY-NC-SA 4.0,
  which a paid tier cannot ship, and "calibration-only" use (fit parameters, ship the parameters) is
  still a derivative use of NC data — it needs legal sign-off, not just a coding decision.
- **Their single-level rule is weak even with the data.** CEFRLex assigns *First occ* (first level with
  non-zero frequency): 25–27 % accuracy against the Beacco reference list, MAE 1.25–1.35. A trained
  model on the six level frequencies reaches 48–54 % (MAE 0.66–0.75); argmax of the levels is 18–19 %.
  A2/B1 are the hardest bands. Any future plan should budget for ~50–60 % exact, ~90–95 % ±1, and
  should not promise the ≥80 % exact target the earlier draft set.
- **Routes considered if it is ever revived**: (a) licence FLELex/FLELex-like data; (b) rebuild the
  CEFRLex method on CC-BY OER coursebooks (Français interactif, Deutsch im Blick, Liberté, …); (c) derive
  difficulty from our own learner behaviour (SRS outcomes/saves, video difficulty) with an IRT-style
  model; (d) expert pairwise elicitation plus band anchors. (b)–(d) need no licence but produce
  `provisional` data by construction.

## Dependencies

- `zerotohero-python-server/utils_dictionary.py` (`_enrich_entry`, `_enrich_russian`, frequency loaders),
  `import_dict_to_sqlite.py`, `level_mapping.py`
- `zerotohero-python-server/routes/sketch_engine.py` (corpus list, key handling)
- `zerotohero-python-server/utils_video_lemma.py` (`lemmatize_video`), `youtube_videos.subs_l2`
- `zerotohero-python-server/import_word_frequency.py` and `utils_word_frequency.py` (ingestion, merge,
  coverage, bands, pivot), `utils_cache.py` (local whole-video lemma cache used by the platform job)
- `data/word_frequency.db` (gitignored), `data/word_bands/band_definition_*.csv` and
  `data/word_pivot/concepts.csv` (committed)
- `packages/shared/src/levels.ts` (`formatProficiencyLevel`, `SCALES`)
- `apps/web/src/components/dictionary-entry-card.tsx`, `apps/web/src/components/token-span.tsx`,
  `apps/web/src/hooks/use-new-card-levels.ts`
- Offline dictionary export (`get_download_entries`) and its versioned band sidecar
  ([SPEC-137](137-offline-word-frequency-bands.md); reuses `routes/word_list.py::build_cefr_index`)

## Product rollout and next-language plan (2026-12-22)

The 37 tracked serving tables include Chinese (`zh`) and 36 frequency-banded languages. SPEC-126/127/137 now expose the Word List and Level Test for all 36, plus the existing Chinese HSK rosters (`zh`/`lzh`). The 27 newly enabled languages were checked against the production Word List and Level Test candidate endpoints; all returned entries. This is a client registry rollout, not a new corpus ingestion or database migration. Dictionary bands remain provisional frequency-derived evidence, not certified exam levels. Bengali and Slovenian have smaller beginner candidate pools; preserve cooldown relaxation and the minimum item-count guard rather than fabricating questions or ratings.

### The six languages in the existing frequency-band pipeline that remain unserved

| Language(s) | Evidence and blocker | Next action |
|---|---|---|
| Croatian (`hr`), Bosnian (`bs`) | Existing band tables: 41,291 and 19,994 raw rows respectively. The dictionary contains 59,655 `hbs` rows / 57,290 unique heads, but no separate `hrv`/`bos` rows. | Design the shared Serbo-Croatian dictionary alias with explicit dialect/orthography rules; validate headword, script, entry-ID and saved-word behavior independently for each language. Rebuild the pruned serving CSVs and verify all seven bands. Do not silently copy Croatian bands to Bosnian or Serbian. |
| Hindi (`hi`) | 675,322 OpenSubtitles words is below the 1 M guard; 14,384 distinct dictionary heads; existing Zipf CSV. Cached Sketch Engine `hitenten17_siv` has 1.228 B words with a tagset. | Probe lemma/POS/document-frequency support and paging, prefer a usable tagged broad-web corpus, calibrate web-only bands, then map Zipf tail. |
| Tamil (`ta`), Urdu (`ur`) | Small subtitle corpora (132,055 and 229,947 words); 4,105 and 3,853 distinct dictionary heads; existing Zipf lists. Large cached web alternatives: `tatenten21_rft` 823.8 M and `urtenten21_rft1` 328.8 M words. | Probe `lempos` or a validated tokenization/lemma fold, then calibrate and report the small reachable dictionary headword population rather than assuming a 16k ladder. |
| Armenian (`hy`) | 24,216 subtitle words, 292,821 platform tokens, 16,433 distinct dictionary heads; no Zipf CSV. Cached `hywiki20` (51.3 M words) and `trends_hy` (48.1 M) are candidates, not verified lemma evidence. | Validate or build Armenian lemmatization and dispersion, choose a broad corpus, create a reproducible compatible Zipf input or explicitly leave the tail unclassified. |

### High-potential languages beyond the original corpus batch

Use the cached Sketch Engine catalog and local dictionary head counts as discovery evidence only, not acceptance. Candidate priorities (OpenSubtitles words / distinct dictionary heads): Estonian 107.4 M / 10,021; Thai 33.2 M / 14,523; Albanian 15.7 M / 6,961; Galician 1.57 M / 31,113; Georgian 1.16 M / 16,736; Basque 3.92 M / 4,304. Estonian already has a tagged subtitle corpus, and Thai/Albanian have large tagged web alternatives (`thtenten18`, `sqtenten20_tnp`). Georgian also has `katenten24` (869.9 M words), tag/lemma behavior unverified. Serbian has a 480 M-word subtitle corpus but shares the unresolved `hbs` dictionary family; it is not automatically covered by Croatian/Bosnian. Sinhala and Malayalam subtitle corpora cross the 1 M floor, but their current dictionaries are too thin for a general 24-question placement test without additional validation (258 / 1,329 heads).

For each candidate: check actual corpus access and sustainable paging; check the corpus register/lemma/POS/document-frequency attributes or validate a local lemmatizer; include the full platform register when the supported engine can process it; calibrate the seven-band doubling ladder against reachable dictionary heads; backfill the Zipf tail only from evidenced frequency lists; review representative low/mid/high bands and proper nouns, run the concept-pivot consistency check, export the versioned pruned serving CSV and offline sidecar, verify Word List facets and eligible Level Test items, then enable the shared client registry. Avoid new paid corpus usage or full-catalog ingestion until the chosen next-wave batch is agreed.

## Norwegian lexical dataset alias (2026-12-22)

The product's Norwegian content, picker, routes, progress and saved-word/review/test-history identity remain `no`. The tracked frequency serving ladder and main Norwegian dictionary use Bokmål (`nb` / Wiktionary `nob`): resolve the **lexical dataset only** from `no` to `nb`, with `nb` requests remaining valid. Do not change the selected locale, migrate saved state, expose an extra tracked band slice, or treat Nynorsk (`nn`) as Bokmål for the Word List or Level Test. The existing no/nn frequency-enrichment rule remains separate.

The Word List and Level Test (SPEC-126/127), dictionary lookups/definition search/entry enrichment, offline dictionary manifest and export, and the band sidecar (SPEC-137) use that same dataset boundary. Preserve requested `no` in responses, cache metadata, download filenames and client keys; reuse the tracked `nb` CSV rather than copying it. Dictionary exact lookup by ID for `no` first uses `nob`, then falls back to the previous generic `nor` table for legacy saved IDs only; the primary vocabulary lookup remains Bokmål. Existing no offline dictionaries can be refreshed to the new primary dataset; saved-entry snapshots and online exact-ID retrieval remain available for legacy IDs.

Evidence: local dictionary has 71,605 `nob` rows vs 1,824 generic `nor` rows; the serving `nb` slice has 15,174 validated tracked heads and seven bands. The catalog exposes `no`, so gating explicitly accepts both `no` and `nb` without counting another CEFR language.
