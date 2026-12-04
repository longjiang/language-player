# SPEC-124: Word Frequency Bands — Register-Aware Frequency Tables and Cross-Language Banding

## Metadata

- **Spec ID**: SPEC-124
- **Feature**: Register-aware word frequency tables (OpenSubtitles / platform subtitles / web) and
  coverage-based, cross-language-consistent frequency bands for dictionary ordering and badges
- **Status**: in-progress (P1–P5 implemented for the French pilot; other languages pending)
- **Created**: 2026-12-04
- **Last Updated**: 2026-12-04 (rev. 2 — label, band definition, band count and register set decided;
  curriculum levels and the ordinal model deferred, see
  [§Deferred](#deferred--curriculum-levels-and-the-ordinal-model))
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

## What changed in this revision

- **Dropped from scope**: licensing a curriculum source (FLELex/ELELex/DAFlex/NT2Lex/SVALex), fitting
  an ordinal model on its level frequencies, and validating against a gold set. The CEFRLex family is
  CC BY-NC-SA, which is incompatible with a paid tier (and "calibration-only" use is still a
  derivative use of NC data — see §Deferred). Without a licensed source there is no per-word CEFR
  target to model, so that work is deferred rather than half-built.
- **Kept and promoted**: the descriptive frequency layer, the band-definition work, and the
  cross-language concept pivot — which now serves as a *consistency check*, not a level model.
- **Decided (2026-12-04)**: the card keeps its seven CEFR-shaped labels (Pre-A1…C2); only the data
  driving them changes. Seven bands stay, and there are exactly three registers. `provisional` stays a
  provenance state recorded in the API, not a reason to hide or rename the badge.

## Current state (verified 2026-12-04)

| Language | Curriculum data in DB | What the badge shows today |
|---|---|---|
| `zh` (also `lzh`) | HSK 2010 + HSK 2025 in `cedict.level` — 12,316 rows | Real HSK level |
| `ru` | Open Russian A1/A2 handpicked (~320 rows) + B1–C2 frequency-derived (5,224 total) | Frequency band, **not** the stored level (see below) |
| `ja` | `edict.level` exists but is **empty** (0 rows) | Frequency band, labelled like JLPT |
| `ko` | `kengdic.level` exists but is **empty** (0 rows) | Frequency band, labelled like TOPIK |
| 40 other Wiktionary languages | `wiktionary.level` is **empty for every language** | Frequency band, labelled CEFR |

Two facts make the current label worse than it looks:

1. **The Russian stored levels are masked.** `_enrich_entry` attaches a frequency level to every
   entry; `_enrich_russian` only polyfills its level `if not entry.get("levels")`, which never fires.
   Documented in ARCH-004 and still true.
2. **`ja`/`ko` are levelled by frequency only.** `level_mapping.EXAMS` lists JLPT and TOPIK as if they
   were wired up; they are not.

The 2026-12-04 ISO 639-3 fix made every Wiktionary language use its own thresholds instead of one
global table. French distribution after the fix, over the 16,751 unique scored heads: Pre-A1 208,
A1 395, A2 800, B1 1,480, B2 2,637, C1 4,380, C2 6,851 — i.e. **41 % of French words are called "C2"**
because the bottom of a 27k wordfreq list is called C2.

Frequency CSVs ship for 42 codes: `ar bg bn bs ca cs da de el en es fa fi fr he hi hr hu hy id is it
ja ko lt lv mk ms nl nb pl pt ro ru sk sl sv ta tr uk ur vi zh`. Every one except `zh` is
frequency-only or (for `ru`) frequency-masked today.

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
- A 500-concept pivot that maps each language's band boundaries onto a common scale, used to flag
  inconsistencies (not to validate a level).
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

Both live in `word_frequency.db`:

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
  dispersion   real,               -- Carroll's D, computed within this corpus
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
- A `band_definition` table records the coverage ladder used, so a band number is reproducible. It is
  loaded from the committed CSV (see §Where the data lives); the CSV is the source of truth and the
  table is the serving copy:

```sql
band_definition (
  lang            text not null,     -- or '*' for the default ladder
  version         text not null,     -- e.g. 'cov-2026-12'
  band            integer not null,  -- 1..7
  coverage_target real not null,     -- cumulative token share, e.g. 0.70 (band 1 ends at 70 %)
  primary key (lang, version, band)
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
10,000 fetched. Pinning the curve to the vocabulary-size benchmarks instead:

| band | target lemmas | coverage at that rank (merged fr pilot) |
|---|---|---|
| Pre-A1 | 150 | 57.8 % |
| A1 | 500 | 68.9 % |
| A2 | 1,000 | 75.2 % |
| B1 | 2,000 | 81.3 % |
| B2 | 4,000 | 86.6 % |
| C1 | 8,000 | 90.7 % |
| C2 | 16,000 | 93.8 % |

The coverage column is the **calibration output**, not a guess: `calibrate` reads the coverage reached at
each benchmark rank on the merged list and writes it to the ladder. It is lower than the subtitle-only
curve above because the platform and web registers add a long tail of diverse vocabulary. The French
pilot (spoken + platform + web, 135,463 merged entries) lands at exactly
150/500/1,000/2,000/4,000/8,000/16,000 cumulative entries; the tail beyond 16,000 stays in C2. The
values must be recalculated whenever a register is added or its depth changes — the first calibration
(60.5 % at 150) was measured before the platform register existed.

**Decision (2026-12-04)**: bands are calibrated from the vocabulary-size benchmarks, not from the
round-number ladder. The coverage column becomes the **cumulative target for each band** (band 1 ends
at 60.5 % of tokens, band 2 at 70.7 %, …, band 7 at 94.8 %), so the rule produces curriculum-shaped band
sizes while coverage stays the thing that keeps languages comparable. The benchmarks are
order-of-magnitude figures and are themselves debated: treat the ladder as a calibrated starting point,
not a truth. The values are a **French calibration** and must be re-measured on at least three
typologically different languages (one Romance, one agglutinative, one isolating/segmented) before the
version is frozen; `import_word_frequency.py calibrate` is the command that produces them.

Implementation details:

- Merge the three registers with the per-language weights stored with the ladder (default 0.5
  platform, 0.3 spoken_film, 0.2 web).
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
- Offline exports filter `redistributable = 0` sources.

## Implementation plan

- **P1 — Schema + fetcher (French pilot).** `word_frequency`, `band_definition`, register map;
  fetch `spoken_film` and `web` for `fr` with the paging walk; validate row counts, tie handling and
  sanity of the top 1,000.
- **P2 — Platform register.** Batch job over `youtube_videos.subs_l2` → lemmatise → aggregate; record
  per-video document frequency; verify token totals against a sample of videos.
- **P3 — Bands.** Implement the coverage ladder, weight defaults per language, and the unbanded rule.
  Compare band sizes against the vocabulary-size benchmarks and French/Turkish comparability; tune and
  version the ladder.
- **P4 — Pivot + gate.** Concept inventory, mapping table, isotonic fit, and the Spearman/±1 gate.
  Any language failing the gate is not shipped a band.
- **P5 — Serve.** API returns `band` + `basis` + `source`; the card keeps its existing label; the
  Russian masking bug and the `ja`/`ko` pseudo-exam labels are fixed in the same pass.
- **P6 — Roll out** to every language with the three registers available; languages without a usable
  spoken/platform corpus stay on the old Zipf ordering and are marked `none` or `provisional` with the
  old basis, explicitly.

## Acceptance criteria

- [ ] `data/word_frequency.db` exists with per-register rows, `lemma+POS` keys, dispersion and
      `docfreq`; no cross-register merging before those are computed; it is rebuilt atomically and is
      not committed.
- [ ] 10,000-entry fetch verified for at least one language per register class, with tie handling
      proven (page N+1 re-fetches the boundary group and dedupes).
- [ ] `band_definition` is versioned and reproducible; re-running a version reproduces identical bands.
- [ ] Platform register is derived from `subs_l2` via the lemmatizer, not from `subs_ngram_tsv`.
- [ ] The concept-pivot gate runs and records Spearman and ±1 results per language pair.
- [ ] No CEFR label is removed or renamed for a `provisional` word; the API exposes `basis`
      (`curriculum` | `provisional`) and `source` for every served level.
- [ ] Band sizes on the French pilot land in the benchmark ranges (Pre-A1 ~150 … C2 ~16,000–20,000) and
      the ladder is re-measured on at least two more typologically different languages.
- [ ] Russian stored levels survive enrichment (regression test).
- [ ] ARCH-004 reflects the band model, the provenance fields and the precedence rule.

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
- **Licensing of the output.** Sketch Engine corpora are licensed for use through the subscription;
  redistributing derived frequency tables in the app needs the same review as any corpus-derived data.

## Decisions (2026-12-04)

1. **Label.** The dictionary card keeps the seven CEFR-shaped labels (Pre-A1…C2). Only the data behind
   them changes. `provisional` is provenance, not a reason to rename or hide the badge.
2. **Band definition.** Bands are pinned to the vocabulary-size benchmarks through the coverage ladder
   in §5, not to the round-number 60/70/78/85/90/94/97 ladder.
3. **Band count.** Seven bands stay. C1/C2 are the least reliable part of any frequency list; that is
   recorded as a risk, not solved by collapsing the scale.
4. **Registers.** Exactly three: `spoken_film`, `platform`, `web`. No optional fourth or fifth.

Tuning that remains: the French coverage calibration in §5 must be re-measured on at least three
typologically different languages before the ladder version is frozen. If the values diverge
materially, the ladder becomes per-language — `band_definition.lang` already supports that.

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
- `zerotohero-python-server/import_word_frequency.py` (new ingestion job) and
  `data/word_frequency.db` (new, gitignored), `data/word_bands/` (committed ladder CSV)
- `packages/shared/src/levels.ts` (`formatProficiencyLevel`, `SCALES`)
- `apps/web/src/components/dictionary-entry-card.tsx`, `apps/web/src/components/token-span.tsx`,
  `apps/web/src/hooks/use-new-card-levels.ts`
- Offline dictionary export (`get_download_entries`)
