# SPEC-124: Word Frequency Bands — Register-Aware Frequency Tables and Cross-Language Banding

## Metadata

- **Spec ID**: SPEC-124
- **Feature**: Register-aware word frequency tables (OpenSubtitles / platform subtitles / web) and
  coverage-based, cross-language-consistent frequency bands for dictionary ordering and badges
- **Status**: draft
- **Created**: 2026-12-04
- **Last Updated**: 2026-12-04 (re-scoped — curriculum levels and the ordinal model are deferred,
  see [§Deferred](#deferred--curriculum-levels-and-the-ordinal-model))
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

1. **The label is wrong.** Frequency rank is not a curriculum level, and no corpus choice fixes it
   (see below). SPEC-124 will not produce CEFR levels.
2. **The underlying numbers are weak.** One Zipf score from one corpus hides the things a leveling
   system actually needs: register, dispersion, document frequency, and lemma/POS identity.

This spec addresses (2) properly and makes (1) honest: build **register-aware frequency tables** with
`lemma+POS` entries, dispersion and document frequency; define **bands by cumulative token coverage**
instead of fixed Zipf cuts; and keep the bands **comparable across languages** with a concept-pivot
consistency check. The result is a better ordering and a band that can be shown without claiming a
curriculum level.

## What changed in this revision

- **Dropped from scope**: licensing a curriculum source (FLELex/ELELex/DAFlex/NT2Lex/SVALex), fitting
  an ordinal model on its level frequencies, and validating against a gold set. The CEFRLex family is
  CC BY-NC-SA, which is incompatible with a paid tier (and "calibration-only" use is still a
  derivative use of NC data — see §Deferred). Without a licensed source there is no per-word CEFR
  target to model, so that work is deferred rather than half-built.
- **Kept and promoted**: the descriptive frequency layer, the band-definition work, and the
  cross-language concept pivot — which now serves as a *consistency check*, not a level model.
- **Explicitly rejected for now**: labelling any band "CEFR A1…C2". Bands are internal `1–7`; the
  user-facing label is an open product question ([§Open questions](#open-questions)).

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

**Therefore**: this spec makes no CEFR claim. It produces an ordering and bands that are
*descriptive*, *comparable across languages*, and *explicitly provisional*. The CEFR label stays for
`zh` (HSK) and the handpicked `ru` A1/A2 slice only, as today.

## Scope

### In scope

- Per-register frequency tables for every L2 with a usable corpus, at `lemma+POS` granularity, with
  `tokens`, per-million, `docfreq`, dispersion and rank stored **per register**.
- Three registers: spoken/film (OpenSubtitles), platform (our own video subtitles), web.
- Band definitions based on **cumulative token coverage**, versioned and per-language, so French and
  Turkish produce comparable bands.
- A 500-concept pivot that maps each language's band boundaries onto a common scale, used to flag
  inconsistencies (not to validate a level).
- Provenance and state (`curriculum` / `provisional` / `none`) on every level we serve; the API keeps
  `frequencyLevel` for ordering only.
- Honest rendering: no CEFR string for a language in `provisional` or `none`.

### Out of scope

- Video/content difficulty (ARCH-033) — unchanged.
- Any user proficiency placement or exam prediction.
- Translating definitions; this is about frequency data and band labels, not sense content.
- **Curriculum sourcing, licensing, the ordinal model and the level gold set** — deferred (§Deferred).

## Data model

New table, written by the ingestion jobs:

```sql
word_frequency (
  lang         text    not null,   -- ISO 639-1 as used by the frequency CSVs
  register     text    not null,   -- 'spoken_film' | 'platform' | 'web' | 'spoken_formal' | 'literary'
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
- A `band_definition` table (or a versioned JSON in the server) records the coverage ladder used, so a
  band number is reproducible:

```sql
band_definition (
  lang            text not null,     -- or '*' for the default ladder
  version         text not null,     -- e.g. 'cov-2026-12'
  band            integer not null,  -- 1..7
  coverage_target real not null,     -- cumulative token share, e.g. 0.60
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
| `web` | `preloaded/<lang>ten<year>` (e.g. `frtenten22_fl3`) | broad, high-volume; prefer the `main`-access corpus over the `trial` one |
| `platform` | our own `youtube_videos.subs_l2` | the register learners actually consume; see §2 |
| `spoken_formal` (optional) | `parlatalk_*`, `parlamint21_*`, `europarl7_*` | parliamentary/formal speech |
| `literary` (optional) | `frantext`, `gutenberg20_*`, `eltec_*` | only where a language has a credible corpus |

Keep the register set small. Every extra corpus costs 11 fetch rounds and adds a noisy dispersion
estimate; four registers is the ceiling worth maintaining.

### 2. Fetching — the 1,000-item cap

Preloaded-corpus wordlists are capped at 1,000 visible items per request (`wllimit: 1000`), and
`wlpage > 1` returns an empty page. `wlmaxfreq` works and still reports the true `total`, so page by
walking the frequency axis down: request the top 1,000 items with `freq <=` the previous page's
minimum, dedupe, repeat. Query `<=` (not `<`) so a tie group at the boundary is re-fetched and deduped
rather than dropped. 11 requests yield 10,000 entries; each page yields 999 new entries when no tie
group exceeds a page.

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

Bands are defined by **cumulative token coverage**, not by fixed Zipf cuts and not by equal counts:

- For each language, compute a merged, weighted frequency list across the registers (weights are a
  per-language setting stored with `band_definition`; default 0.5 platform, 0.3 spoken_film, 0.2 web).
- Band *N* contains the lemmas needed to reach the cumulative coverage target of band *N*, so band
  sizes emerge from the corpus rather than being asserted.
- Default ladder (placeholder — tuning is part of P3): 60 / 70 / 78 / 85 / 90 / 94 / 97 %.
  Sanity target: the resulting lemma counts land near the published vocabulary-size benchmarks
  (A1 ≈ 500, A2 ≈ 1,000–1,500, B1 ≈ 2,000–2,500, B2 ≈ 4,000–5,000, C1 ≈ 8,000, C2 ≈ 16,000–20,000),
  without being forced to match them.

Because the target is coverage, French and Turkish get comparable bands even though Turkish needs
more lemmas per band. The ladder is versioned; changing it re-bands every word, so it gets a changelog
and a "bands changed" note in the release.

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

## States and honesty rules

Every L2 has an explicit state:

| State | Meaning | What may be shown |
|---|---|---|
| `curriculum` | A real curriculum source backs the individual level (`zh` HSK; `ru` handpicked A1/A2) | A CEFR/JLPT/HSK label, with provenance |
| `provisional` | A band inferred from frequency data (this spec) | A band/estimate, **never** a CEFR string |
| `none` | No data | Nothing |

Rules:

- Canonical beats frequency. When both exist, `levels` is the curriculum level and `frequencyLevel` is
  still returned for ordering only.
- `frequencyLevel` is never rendered as a CEFR level for `provisional` or `none`.
- Every served level carries `source`; `level_source = NULL` means frequency-derived.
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
- **P5 — Serve and relabel.** API returns `band` + `bandBasis` + `source`; UI shows a neutral band
  badge for provisional languages; the Russian masking bug and the `ja`/`ko` pseudo-exam labels are
  fixed in the same pass.
- **P6 — Roll out** to every language with the three registers available; languages without a usable
  spoken/platform corpus stay on the old Zipf ordering and are marked `none` or `provisional` with the
  old basis, explicitly.

## Acceptance criteria

- [ ] `word_frequency` exists with per-register rows, `lemma+POS` keys, dispersion and `docfreq`;
      no cross-register merging before those are computed.
- [ ] 10,000-entry fetch verified for at least one language per register class, with tie handling
      proven (page N+1 re-fetches the boundary group and dedupes).
- [ ] `band_definition` is versioned and reproducible; re-running a version reproduces identical bands.
- [ ] Platform register is derived from `subs_l2` via the lemmatizer, not from `subs_ngram_tsv`.
- [ ] The concept-pivot gate runs and records Spearman and ±1 results per language pair.
- [ ] No CEFR string is served for a `provisional` word; `frequencyLevel` is documented as ordering-only.
- [ ] Russian stored levels survive enrichment (regression test).
- [ ] ARCH-004 reflects the band model, the provenance fields and the precedence rule.

## Risks

- **No curriculum signal.** Bands remain descriptive; `cuillère` stays where the corpus puts it. This is
  accepted until a licensed source exists (§Deferred).
- **Register skew.** OpenSubtitles is translated dialogue; the platform corpus is YouTube captions of
  uneven quality; the web corpus is adult written language. The weighted mix is a judgement, not a fact.
- **Sentence-level platform data.** Our subtitles are per-video CSV; document frequency is per video,
  which over-weights long videos unless capped.
- **Cost.** 59 languages × up to 4 registers × 11 pages, plus one full pass over the video table.
- **Licensing of the output.** Sketch Engine corpora are licensed for use through the subscription;
  redistributing derived frequency tables in the app needs the same review as any corpus-derived data.

## Open questions

1. **What is the user-facing label for a provisional band?** Neutral "Band 3" (my preference), none, or
   a descriptive "very common/common/less common". This decides whether the badge can keep its current
   slot in the dictionary card. It is a product decision, not a data one.
2. Is the default coverage ladder (60/70/78/85/90/94/97) acceptable, or should band sizes be pinned to
   the vocabulary-size benchmarks per language?
3. Do we keep seven bands (Pre-A1…C2) or collapse to five, given that the seventh and sixth are the
   least reliable parts of any frequency list?
4. Do we maintain the optional `spoken_formal`/`literary` registers, or keep exactly three?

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
- `packages/shared/src/levels.ts` (`formatProficiencyLevel`, `SCALES`)
- `apps/web/src/components/dictionary-entry-card.tsx`, `apps/web/src/components/token-span.tsx`,
  `apps/web/src/hooks/use-new-card-levels.ts`
- Offline dictionary export (`get_download_entries`)
