# SPEC-124: Word Frequency Bands — Register-Aware Frequency Tables and Cross-Language Banding

## Metadata

- **Spec ID**: SPEC-124
- **Feature**: Register-aware word frequency tables (OpenSubtitles / platform subtitles / web) and
  coverage-based, cross-language-consistent frequency bands for dictionary ordering and badges
- **Status**: in-progress (implementation complete; data rollout partial — see §Remaining work)
- **Created**: 2026-12-04
- **Last Updated**: 2026-12-04 (rev. 3 — French pilot implemented and served; curriculum levels and
  the ordinal model deferred, see [§Deferred](#deferred--curriculum-levels-and-the-ordinal-model))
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

Frequency CSVs ship for 42 codes: `ar bg bn bs ca cs da de el en es fa fi fr he hi hr hu hy id is it
ja ko lt lv mk ms nl nb pl pt ro ru sk sl sv ta tr uk ur vi zh`. At that point every one except `zh`
was frequency-only or (for `ru`) frequency-masked.

## As-built — French pilot (2026-12-04)

Implemented in `zerotohero-python-server` (commits `1831429`, `4bd2a34`, `f8718cb`, `1bdc2f4`,
`273efb4`, `9a2add5`, `802ef10`, `f85a5c6`, `fc7dd80`, `4525f8f`) and served through the existing
dictionary API.

| Piece | Location |
|---|---|
| Tables | `data/word_frequency.db` — `word_frequency`, `corpus_stats`, `band_definition`, `band_run`, `word_band` |
| CLI | `import_word_frequency.py` — `fetch`, `platform`, `calibrate`, `bands`, `pivot`, `report` |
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

Known gaps:

- The French backfill has only been exercised on spot checks; the full head list still needs a run.
- The platform register is a 3,000-video sample, not the full catalog (4.76 M of ~600 k videos).
- Only French has depth beyond 5 k. The pivot languages' C1/C2 bands are empty until their registers
  are fetched to the C2 boundary.
- The French web register is `frWaC`, not frTenTen: `wlmaxfreq` paging on a 23 B-token corpus costs
  ~3 min/page (~1 h for 20 k entries).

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
| Ladder source of truth | `zerotohero-python-server/data/word_bands/band_definition_<version>.csv` | yes, in the Python repo |
| Raw fetch output per corpus | `zerotohero-python-server/data/word_frequency/{lang}/{register}.csv` | no |
| Platform token counts | Supabase `youtube_videos.subs_l2`, read during ingestion only | n/a |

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
| `web` | `preloaded/<lang>ten<year>` (e.g. `frtenten22_fl3`) | broad, high-volume; prefer the `main`-access corpus over the `trial` one. The French pilot uses `preloaded/frwac1_1_ws`: `wlmaxfreq` paging on frTenTen costs ~3 min/page (~1 h for 20k), while frWaC pages in ~3 s |
| `platform` | our own `youtube_videos.subs_l2` | the register learners actually consume; see §2 |

Exactly three registers — no optional fourth/fifth (decided 2026-12-04). Each extra corpus costs a
full fetch round and adds a noisy dispersion estimate, and the band definition only needs enough
register spread to separate "what you hear" from "what you read".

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

Observed cost: ~2–4 s per 1,000 on OpenSubtitles (~460 M tokens), ~25 s per 1,000 on frTenTen
(~23 B tokens). The Flask `/sketch-engine-proxy` has a 30 s upstream timeout, so the web register
must not go through it as-is; either raise the timeout for a dedicated endpoint or run the batch job
directly with the key from `.env`.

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
3. **No Zipf fallback for a language that has bands.** The Zipf ruler is a different scale and would
   relabel exactly the tail the bands leave unclassified. Uncovered heads stay unclassified; only
   languages without a band table keep the legacy fallback.

Per-language ladders (`band_definition_<version>_<lang>.csv`) follow from (1): the same doubling shape for
every language, at that language's own coverage values. Cross-language band equality is therefore
approximate in coverage terms and exact in shape.

Implementation details:

- Merge the three registers with the per-language weights recorded in `band_run` (default 0.5
  platform, 0.3 spoken_film, 0.2 web, renormalised over the registers a language actually has).
- Compute `coverage(N)` over the merged list; record the rank at each target.
- Assign band *N* to entries in `(rank_{N-1}, rank_N]`.
- Entries beyond the last boundary stay in band 7; they are not "more than C2", they are simply past
  the sampled list. Never label a word as easier or harder than the brackets allow.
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
- **No Zipf fallback for a banded language.** Heads the bands do not cover are unclassified
  (`levels: null`); the legacy fallback exists only for languages with no band table.
- **`source` records provenance**: `cov-2026-12` (fetched), `lemma`, `targeted`, or `zipf-mapped`.
- Offline exports filter `redistributable = 0` sources.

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

**Residual.** ~120 scored heads remain unclassified — proper names the POS filter misses (`nicol`), and
levels with no map entry. They are the honest floor of the current data.

## Implementation plan

- **P1 — Schema + fetcher. ✅** `word_frequency`, `corpus_stats`, `band_definition`, `word_band`;
  20 k entries for `spoken_film` and `web` with the tie-safe paging walk.
- **P2 — Platform register. ✅ (pilot)** Batch job over `youtube_videos.subs_l2`, cache-aware, with
  per-video document frequency; 3,000-video sample stored. The full-catalog run is still a one-liner.
- **P3 — Bands. ✅** Coverage ladder, calibration, merge weights, the evidence policy and band
  assignment are implemented and recorded (`band_run`).
- **P4 — Pivot + gate. ✅** 47-concept inventory, Spearman/±1 gate and isotonic fit; passes for six
  languages on the spoken register.
- **P5 — Serve. ✅** Bands are served with `basis`/`source`/`levelBasis`; the card label is unchanged;
  the Russian precedence bug and the `ja`/`ko` exam metadata are fixed. Targeted backfill keeps
  unbanded dictionary heads off the Zipf ruler.
- **P6 — Roll out. ✅ (command) / ⏳ (execution)** `rollout` fetches and bands languages, skipping
  existing registers and aborting cleanly on auth failures. Running it over the remaining languages
  is a data operation, not a code change.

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
- [x] Band sizes on the French pilot land at the benchmark sizes (150 / 500 / 1,000 / 2,000 / 4,000 /
      8,000 / 16,000 cumulative).
- [x] Russian stored levels survive enrichment (regression test).
- [x] ARCH-004 reflects the band model, the provenance fields and the precedence rule.
- [x] **Evidence policy**: platform-only entries below 5 tokens over 3 videos get no band; entries in
      a fetched web/spoken list always keep one.
- [x] **Bounded C2**: entries past the last boundary get no band, and a banded language does not fall
      back to the Zipf ruler.
- [x] **Non-vocabulary filter**: proper nouns, letters, symbols and abbreviations get no level.
- [x] **Per-language doubling ladders** calibrated on dictionary heads; each language's bands double
      instead of collapsing into the last band.
- [x] **Zipf-mapped tail**: uncovered heads get the modal band for their Zipf level (`source:
      zipf-mapped`), learned per language and forced monotone.
- [x] **Inflection filter**: inflected/variant heads never carry a band (the lemma does).
- [ ] Full French backfill run over every unbanded head (the command is implemented and spot-checked).
- [x] Sketch Engine failure handling: auth aborts without partial writes, transient retries, request
      errors skip the corpus, and the rollout reports per language.
- [ ] Ladder re-measured on at least two more typologically different languages before the version is
      frozen.
- [ ] Every language with three usable registers fetched to the C2 boundary (P6).

## Risks

- **A label can outrun its data.** Bands are descriptive, so `cuillère` may still land in the wrong
  band while the card shows the same CEFR-shaped label a curriculum level would show. Accepted as a
  product-continuity decision; `basis` and `source` keep it auditable.
- **Register skew.** OpenSubtitles is translated dialogue; the platform corpus is YouTube captions of
  uneven quality; the web corpus is adult written language. The weighted mix is a judgement, not a fact.
- **Sentence-level platform data.** Our subtitles are per-video CSV; document frequency is per video,
  which over-weights long videos unless capped.
- **Cost.** 59 languages × 3 registers × ~20 pages (to reach the C2 boundary), plus one full pass over
  the video table. OpenSubtitles pages are ~2–4 s; web corpora ~25 s.
- **C2 is a catch-all.** Every entry past the C1 boundary is band 7; with no unbanded rule the French
  pilot's C2 holds 127 k entries, most of them rare hapax or POS noise. Filtering by `docfreq` /
  dispersion is the next change and will shrink it substantially.
- **POS noise.** The corpus tags produce low-frequency POS variants (`eau` as "pronoun", `cuillère` as
  "verb"). Serving collapses to the easiest band per lemma, so badges are unaffected, but the table
  carries the noise.
- **Licensing of the output.** Sketch Engine corpora are licensed for use through the subscription;
  redistributing derived frequency tables in the app needs the same review as any corpus-derived data.

## Remaining work (as of 2026-12-05)

**Rollout**: 38 languages now have a 20 k spoken register. The OpenSubtitles set is covered except
`hy`, `hi`, `ta`, `ur` (their corpora are too small for the 1 M-token guard) and `zh` (its corpus is not
named `OS_zh`). Corpora without a `lempos` attribute (`ar`, `bn`, `bs`, `fa`, `hi`) fall back through
`lemma` → `lc` → `word`; Norwegian maps to `OS_no`. Platform registers were added for `nl`, `pl`, `da`, `sv`, `ro` and `ca`.

**Validation** (production word-list facets — every band should roughly double):

| language | bands 1→7 |
|---|---|
| fr (Romance) | 250 / 250 / 501 / 999 / 1,984 / 3,965 / 7,866 |
| es (Romance) | 217 / 215 / 431 / 863 / 1,723 / 3,451 / 6,905 |
| tr (agglutinative) | 78 / 78 / 156 / 315 / 624 / 1,250 / 2,505 |
| ja (segmented) | 209 / 188 / 408 / 772 / 1,568 / 3,372 / 7,802 |
| vi (isolating) | 61 / 61 / 121 / 244 / 486 / 973 / 1,951 |

Each family doubles, which is what the per-language ladders are calibrated for. Absolute sizes scale
with the number of reachable heads for that language.

Still open:

- **Platform registers** for languages other than fr, en, es, de, it, pt, ru, ja, zh, ko, nl, pl, da,
  sv, ro, ca; the job is local (Supabase + spaCy) and unaffected by the SE quota.
- **No usable spoken corpus**: `hy`, `hi`, `ta`, `ur`, `zh` keep platform-only or no bands.
- **Unclassified tail**: mitigated by the Zipf map — 2,105 of the 2,650 uncovered heads now carry a
  `zipf-mapped` band; ~425 inflected forms and ~120 edge cases (proper names the POS filter misses) stay
  unclassified by design.

## Production rollout

The code is committed; the database is not (gitignored). To ship what exists:

1. Push `zerotohero-python-server` to its GitLab remote **on the branch the host deploys** (the README
   documents `master` vs `end_result`; confirm which one runs).
2. Put `data/word_frequency.db` on the host: copy the local file (~300 MB: the French three-register pilot
   plus ten platform registers) or rebuild it there with `import_word_frequency.py` (needs Supabase, the
   spaCy models and SE quota).
3. `data/word_bands/band_definition_cov-2026-12.csv` is committed and ships with the code.
4. Restart Flask/gunicorn so `_load_word_bands` reloads.
5. Verify: `POST /dictionary/lookup {"text":"cuillère","l1":"en","l2":"fr"}` →
   `basis: "provisional"`, `source: "cov-2026-12"`, `frequencyLevel: 5`.

Web and mobile need no change: the fields are additive and the badge label is unchanged.

## Open questions

1. **When to freeze the ladder.** The French calibration must be reproduced on at least two
   typologically different languages; if coverage diverges much, the ladder becomes per-language
   (`band_definition.lang` already supports it).
3. **Platform corpus size.** 3,000 videos is a sample; the full pass is ~600 k videos. Does the
   platform weight stay at 0.5 until it is complete?
4. **Web corpus depth.** frWaC was used because frTenTen's paging costs ~1 h per 20 k entries. Do we
   accept the smaller corpus, or run frTenTen as an overnight batch?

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
- Offline dictionary export (`get_download_entries`)
