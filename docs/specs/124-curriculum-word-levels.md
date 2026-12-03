# SPEC-124: Curriculum Word Levels — Real CEFR/Exam Data for Languages Without It

## Metadata

- **Spec ID**: SPEC-124
- **Feature**: Replace frequency-derived CEFR badges with per-word curriculum
  levels (CEFR / exam lists) sourced from licensable references, for every L2
  that does not already carry canonical levels
- **Status**: draft
- **Created**: 2026-12-04
- **ROADMAP Phase**: Phase 4: Dictionary (follow-up)
- **See also**:
  - [ARCH-004 — Python Dictionary DB Schema](../arch/004-python-dictionary-db-schema.md) § Word Level Assignment
  - [ARCH-033 — Difficulty → Level Bucketing](../arch/033-difficulty-level-bucketing.md) — video/content banding, deliberately *not* this problem
  - [ADR-0006 — Consolidated Lexical Data Types](../adr/0006-consolidated-lexical-data-types.md) — `levels[]` shape
  - [SPEC-066 — SRS Review Page](066-srs-review-page.md) — level-first new-card ordering consumes these levels

## Overview

The CEFR badge on a dictionary card is, for almost every language, a
**frequency band**, not a curriculum level. A word's Zipf score from
`data/frequency-lists/zipf_frequency_list_{lang}.csv` is cut into seven bands
(`utils_dictionary._derive_level_thresholds`) and each band is renamed to a
CEFR label (`level_mapping.frequency_level_to_cefr`). The badge then asserts
"CEFR B2" through `formatProficiencyLevel` in `packages/shared/src/levels.ts`.

That was tolerable while the alternative was nothing. It is not tolerable once
the label drives learning decisions (level-first review ordering, the
`hardWords` phonetics filter, and a visible proficiency claim to the user), and
it is actively misleading for languages whose real curriculum data we already
hold but never read.

This spec defines how real curriculum data is sourced, licensed, stored and
served; what happens to the languages that have none; and how accuracy is
measured before a curated label replaces a frequency one. French is the pilot.

## Current state (verified 2026-12-04)

| Language | Curriculum data in DB | What the badge shows today |
|---|---|---|
| `zh` (also `lzh`) | HSK 2010 + HSK 2025 in `cedict.level` — 12,316 rows | Real HSK level |
| `ru` | Open Russian A1/A2 handpicked (~320 rows) + B1–C2 frequency-derived (5,224 total) | Frequency band, **not** the stored level (see below) |
| `ja` | `edict.level` exists but is **empty** (0 rows) | Frequency band, labelled like JLPT |
| `ko` | `kengdic.level` exists but is **empty** (0 rows) | Frequency band, labelled like TOPIK |
| 40 other Wiktionary languages | `wiktionary.level` is **empty for every language** | Frequency band, labelled CEFR |

**Open Russian is not a curriculum source beyond A1/A2.** Their own
[TORFL page](https://en.openrussian.org/torfl) says: of ~91,000 words, about
5,300 have a level, and *"We handpicked the A1 and A2 words and the B1 to C2
words follow how often they are actually used."* The local dump matches that
shape — 86 A1, 233 A2, 482 B1, 980 B2, 1,474 C1, 1,969 C2 — so the 1,969 C2
rows are the rarest slice of a usage-frequency ranking, not a C2 lexicon. For
scale, the official TORFL lexical minima are 780 (A1), ~1,300 (A2), 2,300 (B1),
up to 10,000 (B2), ~11,000 (C1), and there is no C2 list at all (the source
books say a C2 list makes no sense). Treat `ru` as: manual data for A1/A2,
provisional frequency bands for B1–C2.

Two facts make the current label worse than it looks:

1. **The Russian stored levels are masked.** `_enrich_entry` attaches a
   frequency level to every entry; `_enrich_russian` only polyfills its level
   `if not entry.get("levels")`, which never fires. Documented in
   [ARCH-004](../arch/004-python-dictionary-db-schema.md) and still true.
2. **`ja`/`ko` are levelled by frequency only.** `level_mapping.EXAMS` lists
   JLPT and TOPIK as if they were wired up; they are not. The per-language Zipf
   thresholds for `ja`/`ko` simply produce seven bands.

The 2026-12-04 ISO 639-3 fix (ARCH-004 § ISO 639-3 normalization) made every
Wiktionary language use its own thresholds instead of one global table. That
corrected the *arithmetic*; it did not make the label a CEFR judgement. French
distribution after the fix, over the 16,751 unique scored heads: Pre-A1 208,
A1 395, A2 800, B1 1,480, B2 2,637, C1 4,380, C2 6,851 — i.e. 41% of French
words are called "C2" because the bottom of a 27k wordfreq list is called C2.

## Why frequency is not a level

Frequency rank and learning difficulty are correlated but systematically
divergent. Verified against the 27k French list:

| Word | Zipf | Frequency band | Curriculum reality |
|---|---|---|---|
| `gouvernement` | 5.46 | A1 | B1+ |
| `néanmoins` | 4.74 | B1 | B2/C1 |
| `boulangerie` | 3.83 | C1 | A2/B1 |
| `cuillère` | 3.80 | C1 | A1/A2 |
| `parapluie` | — | no level | A1 |

Concrete everyday vocabulary is under-represented in adult corpora, so it is
rated too hard; abstract/news vocabulary is over-represented, so it is rated
too easy. No amount of threshold tuning fixes this: the ordering itself is
wrong for those words.

## Goals

- **G1** — A per-word curriculum level from a citable, licensed source,
  attached to the dictionary row and surfaced with provenance.
- **G2** — Frequency stays, but only for ordering, coverage and "unclassified"
  state. It is never presented as a CEFR level.
- **G3** — Canonical curriculum levels beat frequency levels, including the
  Russian masking bug and any future source.
- **G4** — At minimum per part of speech; per sense where the source provides
  it.
- **G5** — Every L2 has an explicit state: `curriculum`, `provisional` or
  `none`. No silent claims.
- **G6** — Offline dictionary exports respect each source's redistribution
  terms.

## Non-goals

- Video/content difficulty (ARCH-033) — unchanged.
- User proficiency placement or CEFR exam prediction.
- Translating curriculum definitions; this is a level, not a definition, change.

## Licensing — the blocking decision

The obvious French source, **FLELex**, is licensed
**[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)**
(the [official download page](https://cental.uclouvain.be/cefrlex/flelex/download/)
states the licence and offers 14,236 lemmas with TreeTagger POS, or 17,871 with
the CRF tagger including multiword expressions). The whole CEFRLex family
(FLELex, EFLLex, ELELex, DAFlex, NT2Lex, SVALex/SweLLex) is published under the
same non-commercial licence. **Shipping FLELex inside a paid Pro tier is a
licence violation** unless we obtain separate permission.

Three routes, in order of preference:

1. **Ask for a commercial licence** from CENTAL/UCLouvain (they grant
   exceptions for research collaborations; a paid product needs a negotiated
   term). Cleanest legally; unknown cost/time.
2. **Calibration-only use.** Use FLELex offline to fit and validate a mapping
   from our own signals (Zipf, POS, corpus dispersion) to CEFR bands, and ship
   the fitted *parameters*, not its word list. Legally safer, but per-word
   accuracy depends on the model and needs the evaluation in §Evaluation.
3. **Build from openly licensed corpora** (e.g. textbook/subtitle corpora with
   permissive licences) plus expert review. Most work, cleanest ownership.

Until one route is chosen, **no source data is ingested**. Every source gets a
row in `level_sources` with `license` and `redistributable`; `redistributable
= false` sources are excluded from offline export at query time.

National/exam lists (Goethe, Cervantes, Camões, JLPT, TOPIK, TÖMER) are usually
copyrighted and often not officially published at all — each needs the same
review before use.

Open Russian is the exception: its [dictionary data](https://en.openrussian.org/dictionary-data)
is **CC BY-SA 4.0**, which allows commercial use with attribution — but the
share-alike term means any derived level data must be published under
CC BY-SA too. That is a product decision (open-sourcing our Russian levels),
not just a legal one.

## Source inventory

### Tier 1 — already in the database

| Language | Source | State |
|---|---|---|
| `zh`/`lzh` | HSK 2010/2025 (`cedict.level`) | Works; keep |
| `ru` | Open Russian (`open_russian.level`, 5,224 = ~320 handpicked A1/A2 + B1–C2 by usage frequency) | Masked by frequency; fix precedence. Only A1/A2 are curriculum-quality |

### Tier 2 — CEFRLex family (same non-commercial licence)

| Language | Resource | Size |
|---|---|---|
| `fr` | FLELex | 14,236 lemmas (TT) / 17,871 (CRF, incl. MWEs) |
| `en` | EFLLex | — |
| `es` | ELELex | — |
| `de` | DAFlex | — |
| `nl` | NT2Lex | — |
| `sv` | SVALex / SweLLex | — |

### Tier 3 — national/exam lists (licence to verify per source)

`it` (De Mauro *Vocabolario di base*), `pt` (Camões PLE referentials),
`ja` (JLPT — official lists are not published; community lists have unclear
licence), `ko` (TOPIK — same problem), `pl`, `tr`, `ar`, `he`, `hi`, `th`,
`vi`, `id`, `ms`, `fa`, `ur`, `bn`, `ta`, `uk`, `el`, `cs`, `sk`, `sl`, `hr`,
`bs`, `ro`, `hu`, `bg`, `lt`, `lv`, `mk`, `hy`, `is`, `da`, `nb`, `ca`.

### Tier 4 — no curriculum source known

Most of Tier 3 will resolve to Tier 4 after review. These keep frequency
ordering but must stop claiming CEFR: the UI shows a neutral "frequency band"
badge (or nothing) and the API marks the level `provisional`.

### Full L2 inventory

`zipf_frequency_list_*.csv` currently ships for 42 codes:
`ar bg bn bs ca cs da de el en es fa fi fr he hi hr hu hy id is it ja ko lt lv
mk ms nl nb pl pt ro ru sk sl sv ta tr uk ur vi zh`. Every one of them except
`zh` is either frequency-only or (for `ru`) frequency-masked today.

## Data model

The existing `level` column is already the right shape — comma-separated
`scale:value` pairs (`hsk_2025:3,hsk_2010:4`, `cefr:A2`). Extend it with
provenance:

- **`level_source`** `TEXT` on each dictionary table — a `level_sources.id`
  (e.g. `flelex-2020`, `hsk-2025`, `openrussian-2024`). `NULL` means the level
  is frequency-derived.
- **`level_sources`** table: `id`, `language`, `name`, `version`, `url`,
  `license`, `redistributable` (0/1), `ingested_at`, `notes`.
- **API**: each `levels[]` item gains `source` (and the entry gains
  `levelSource`), so clients can distinguish `curriculum` from `provisional`.
  `frequencyLevel` remains for ordering and must be documented as such.

Rules:

- Canonical beats frequency (G3). When both exist, `levels` is the curriculum
  level and `frequencyLevel` is still returned for ordering.
- One row per POS; if a source disagrees across POS, store per row.
- Multiword expressions only match on exact head; they must not leak into
  single-token lookup or the tokenizer.
- Re-ingestion is idempotent and versioned; a new source version rewrites only
  rows it owns.

## Pipeline

1. **Collect** — download the source into `data/levels/{source}/` (gitignored),
   record its licence and version in `level_sources`.
2. **Normalize** — NFC, lowercase for matching, strip stress/POS decorations;
   map the source's tagset to our `part_of_speech`.
3. **Match** — `(head, POS)` first, then head-only; report unmatched lemmas to
   `data/levels/{source}/unmatched.csv` for review (do not silently drop them).
4. **Write** — `import_levels.py --source <id> --lang <code>` sets `level` and
   `level_source` on every matched row, never overwriting a higher-precedence
   source.
5. **Report** — coverage by POS and by frequency decile; a source that covers
   less than ~60% of the top 5k lemmas is flagged before shipping.
6. **Serve** — `_enrich_entry` prefers `db_levels`; `_enrich_russian` stops
   masking; offline export filters `redistributable = 0`.

## Evaluation

A curated badge must be demonstrably better than the frequency band it
replaces, or it should not ship.

- **Gold set**: 200 words per language, stratified across the seven bands,
  labelled by a fluent reviewer and adjudicated by a second. Kept out of the
  source data where possible (FLELex has per-band frequencies, so a held-out
  slice can be carved from another source or from textbook samples).
- **Metrics**: exact-band agreement, ±1 agreement, and **false-easy rate**
  (word labelled easier than gold) separately from false-hard — telling a
  learner that a hard word is easy is the costly error.
- **Baseline**: run the same gold set against today's frequency labels.
- **Targets**: ≥80% exact, ≥95% within ±1, false-easy ≤5% on the gold set, and
  a band distribution within ±5 points of CEFR vocabulary-size expectations.
- **Recording**: results committed to this spec (or a sibling results doc).

## Rollout

- **Phase 0** — licensing decision (§Licensing). Blocking.
- **Phase 1** — correctness and honesty: fix Russian precedence, add
  `level_source`, mark every frequency-derived level `provisional`, and relabel
  non-curated badges. No new data needed.
- **Phase 2** — French pilot behind a flag (`LEVELS_CURRICULUM=fr`), evaluated
  against the gold set; keep the previous behaviour for comparison.
- **Phase 3** — CEFRLex languages once the licence route is settled.
- **Phase 4** — exam languages (`ja`, `ko`) only if their lists are licensed.
- **Phase 5** — everything else stays `provisional` with an explicit UI state.

## Acceptance criteria

- [ ] A curated source's levels are served with provenance; the badge names the
      source on hover/detail.
- [ ] `frequencyLevel` is never rendered as a CEFR level for a language in the
      `provisional` or `none` state.
- [ ] Russian stored levels survive enrichment (regression test; A1/A2 are
      the only curriculum-quality ones today).
- [ ] Coverage and unmatched-word reports exist for every ingested source.
- [ ] Offline export excludes non-redistributable sources (test).
- [ ] Gold-set metrics are met and recorded before a language flips to
      `curriculum`.
- [ ] ARCH-004 reflects the precedence rule and the provenance fields.

## Risks

- **Licensing blocks the whole feature.** Mitigated by Phase 1 shipping value
  without any source, and by route 2 (calibration-only) as a fallback.
- **Coverage gap.** FLELex's ~14k lemmas is smaller than our 27k French list;
  words outside it still have no curriculum level. The UI must show that
  honestly rather than falling back to a frequency band dressed as CEFR.
- **Per-POS vs per-sense.** Sources are mostly per POS; polysemy (e.g. `latte`,
  plank vs coffee) stays unresolved.
- **Label churn.** Levels already shifted on 2026-12-04; another wholesale
  change needs a changelog and a clear "provisional" state so saved-word
  ordering is not silently reshuffled.

## Open questions

1. Which licensing route for FLELex — commercial licence, calibration-only, or
   rebuild? (Needs a decision before Phase 2.)
2. Is "frequency band" an acceptable user-facing badge, or should non-curated
   languages show no level at all?
3. Keep seven bands (Pre-A1…C2) or collapse to six CEFR levels? Seven exists
   only to mirror HSK/JLPT-style depth.
4. Do we invest in `ja`/`ko` exam lists (unpublished, community-sourced) or
   treat them as `provisional` indefinitely?
5. Who owns and adjudicates the per-language gold sets?

## Dependencies

- `zerotohero-python-server/utils_dictionary.py` (`_enrich_entry`,
  `_enrich_russian`, loaders), `import_dict_to_sqlite.py`, `level_mapping.py`
- `packages/shared/src/levels.ts` (`formatProficiencyLevel`, `SCALES`)
- `apps/web/src/components/dictionary-entry-card.tsx`,
  `apps/web/src/components/token-span.tsx`,
  `apps/web/src/hooks/use-new-card-levels.ts`
- Offline dictionary export (`get_download_entries`)
