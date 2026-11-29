# SPEC-116: HSK Grammar Point Matching — 2025 ↔ 2010

> **Archived 2026-11-29.** This approach matched whole 2025 rows to whole 2010
> rows and reached 304 of 593 with gold precision 0.93. It was superseded by
> [SPEC-117](117-hsk-2025-grammar-items.md) because many 2025 rows are
> *enumerations of several grammar points* (`需要、该、应该、愿意、得`), so a single
> 2010 row could only ever describe one member. The output is kept under
> `data/grammar/archive/` for reference; the scripts still run against it.

## Metadata

- **Spec ID**: SPEC-116
- **Feature**: Match every HSK 2025 grammar point to its best HSK 2010
  counterpart and emit one merged dataset
  (`hsk-2025-grammar-matched.csv`) covering all seven levels
- **Status**: superseded (2026-11-29) by
  [SPEC-117](117-hsk-2025-grammar-items.md)
- **Created**: 2026-11-29
- **ROADMAP Phase**: Phase 5: Content Features
- **See also**:
  - [ADR-0006 — Consolidated Lexical Data Types](../adr/0006-consolidated-lexical-data-types.md)
    — the `ProficiencyLevel` / `ScaleId` shapes this dataset must agree with
  - `packages/shared/src/types.ts` — `ScaleId`, `ProficiencyLevel`
  - `packages/shared/src/levels.ts` — `SCALES.hsk_2025` (the `1–7` label map)
  - `docs/arch/004-python-dictionary-db-schema.md` — how HSK levels are stored
    today (`hsk_2025:3,hsk_2010:4`)

## Overview

The HSK 2025 syllabus and the HSK 2010 syllabus describe overlapping grammar
with different taxonomies. The 2025 list is **categorised** (`category` →
`subcategory` → `detail`, one row per teaching unit, examples only). The 2010
list is a **pattern bank** (one pattern per row, with pinyin, an English gloss,
one example + translation, and a lecture URL). Neither supersedes the other:
2025 carries the current syllabus structure, 2010 carries the teaching
material.

This spec defines a **repeatable matching pipeline** that, for each 2025 row,
finds the best 2010 row and attaches its teaching payload, producing the
merged record below. Output is one CSV per 2025 level, then one merged CSV.

```json
{
  "id": 333,
  "hsk_2025_level": 4,
  "hsk_2010_level": 4,
  "category_1": "句子的类型",
  "category_2": "复句",
  "category_3": "让步复句",
  "grammar_point": "即使……，也……",
  "examples": "你即使干到明天早上，恐怕也干不完。\n即使工作再忙，也要常回家看看父母。",
  "2010_code": "4.01.4",
  "2010_structure": "即使……也……",
  "2010_structure_english": "even if…, still…",
  "2010_wildcard": "即使*也*",
  "2010_review": "",
  "2010_example": "即使冬天很冷，他也每天去操场跑步。",
  "2010_example_english": "Even if it’s very cold in winter, he still goes to the playground to jog every day.",
  "2010_lecture_url": "https://chinesezerotohero.teachable.com/courses/281078/lectures/4332387"
}
``````

## Goals

- Produce `data/grammar/hsk-2025-grammar-matched.csv`: **593 rows**, all seven
  2025 levels, in the 15-field shape above, deterministic and diffable.
- Keep the two source CSVs beside it under version control, so the pipeline is
  reproducible from a clean checkout rather than from a scratch directory.
- Make the match decision **auditable** — every row either has an automatic
  score in a side report or a recorded adjudication, so no pairing is implicit.
- Keep the pipeline **re-runnable**: new source CSVs in, same-shape output out.

## Non-goals

- No database table, API endpoint, or UI in this spec. This produces a CSV
  artifact only.
- No translation of Chinese category labels (values stay in Chinese).
- No editorial rewriting beyond the entries in `corrections.csv`. Source typos
  are corrected, but only through that committed, reviewable list — never by
  hand-editing the raw syllabi (see [Source corrections](#source-corrections)).
- Not a strict 1:1 bijection. See [Uniqueness policy](#6-uniqueness-policy-what-reuse-means).

## Where the data lives

All grammar data lives with the other HSK syllabus data, in the backend repo:

```
zerotohero-python-server/data/grammar/
├── source/                                  ← raw syllabi, verbatim, never edited
│   ├── hsk-2010-grammar.csv
│   └── hsk-2025-grammar.csv
├── extracted/                               ← per-level extraction (intermediate)
│   ├── hsk-2010-grammar-level-{1..6,7-9}.csv
│   └── hsk-2025-grammar-level-{1..6,7-9}.csv
├── matched/                                 ← per-level matched output (intermediate)
│   ├── hsk-2025-grammar-level-{1..6,7-9}-matched.csv
│   ├── hsk-2025-grammar-matched-report.csv
│   └── hsk-2025-grammar-matched-unmatched.csv
├── adjudications.csv                        ← LLM/human match decisions (input, see below)
└── hsk-2025-grammar-matched.csv             ← THE DELIVERABLE
```

Rationale: the sibling directory `data/dictionaries/` already holds
`hsk_2010.csv`, `hsk_3.0_2025.csv` and `hsk_standard_course.csv` — the same
family of HSK reference data, and the eventual consumer of this file is the
planned **Study → Grammar** lookup (Chinese only).

⚠️ **`zerotohero-python-server/` is a separate git repository**, and the
monorepo gitignores it (`.gitignore:5`). Consequences:

- The data is version-controlled in **that** repo, not the monorepo. Commit
  there with `cd zerotohero-python-server` (per `AGENTS.md` § Project Identity).
- `data/` is tracked in that repo today (4,212 files, including
  `data/dictionaries/hsk_*.csv`), so no `.gitignore` exception is needed. Add
  only the generated files listed above — not `data/dictionaries.db*`.
- The matching script lives in the monorepo at `scripts/grammar-match/` and
  reads/writes these paths. Defaults assume the two repos are checked out side
  by side; each path is overrideable by CLI flag so the script is not bound to
  one machine's layout.

## Inputs

| Set | Path | Rows |
|---|---|---|
| 2025 (raw) | `data/grammar/source/hsk-2025-grammar.csv` | 600 data + 7 level headers |
| 2010 (raw) | `data/grammar/source/hsk-2010-grammar.csv` | 1,016 |
| 2025 (extracted) | `data/grammar/extracted/hsk-2025-grammar-level-{1..6,7-9}.csv` | 593 |
| 2010 (extracted) | `data/grammar/extracted/hsk-2010-grammar-level-{1..6,7-9}.csv` | 1,016 |

Per-level row counts (2025): 70 / 78 / 96 / 95 / 70 / 50 / 134.
Per-level row counts (2010): 59 / 61 / 78 / 171 / 209 / 114 / 324.

The extraction step (raw → `extracted/`) is already implemented and validated
(0 field mismatches across all 14 files, md5-stable re-runs). It is workplan
item 0 so the pipeline is reproducible from the committed sources.

## Outputs

| File | Contents |
|---|---|
| `data/grammar/matched/hsk-2025-grammar-level-{N}-matched.csv` | One per level; the same 21 columns as the deliverable |
| `data/grammar/hsk-2025-grammar-matched.csv` | The merged deliverable: exactly the 21 columns, all levels |
| `data/grammar/matched/hsk-2025-grammar-matched-report.csv` | QA side report: `id, matched_code, match_score, match_status, reason` |
| `data/grammar/matched/hsk-2025-grammar-matched-unmatched.csv` | Rows with no acceptable match, for adjudication |

The deliverable carries the **16 content fields first, in order**, then five
provenance columns appended (`match_score`, `match_status`, `match_source`,
`confidence`, `rationale`) so an adjudication can be reviewed inline rather than
by joining against `adjudications.csv`. The core 15 keep their positions, so a
consumer reading by name or by index is unaffected.

> **Reviewer override (2026-11-29).** The draft required diagnostics to live
> *outside* the deliverable. That was reversed on review: reading a decision next
> to the row it describes is materially easier than a join, and the extra columns
> are inert for consumers that ignore them.

> **Why `scorer_*` and not `match_*`.** The columns were first named
> `match_score` / `match_status`, which read as the row's outcome. They are not:
> 109 of the 304 matched rows show `unmatched` or `needs_review` *and* carry a
> 2010 payload, because the scorer produced nothing and a decision supplied the
> match. Row 55 (`处所+有+数量短语+名词`) is the canonical case —
> `scorer_score 0.0`, `scorer_status unmatched`, `match_source adjudicated`,
> code `1.10.1`. Renaming removed the apparent contradiction without changing
> the data.

## Output record: field provenance

| # | Field | Source | Rule |
|---|---|---|---|
| 1 | `id` | 2025 `id` | Integer as-is. The row key; unique across the merged file. |
| 2 | `hsk_2025_level` | 2025 `level` | `"HSK4"` → `4` (integer). `"HSK7-9"` → `7` (top band collapses to the `SCALES.hsk_2025` numeric `7`). |
| 3 | `hsk_2010_level` | matched 2010 `level` | `"HSK4"` → `4` (integer). Same normalisation. Empty if unmatched. |
| 4 | `category_1` | 2025 `category` | Verbatim (Chinese). |
| 5 | `category_2` | 2025 `subcategory` | Verbatim; empty string when the source cell is empty. |
| 6 | `category_3` | 2025 `detail` | Verbatim; empty string when the source cell is empty. |
| 7 | `grammar_point` | 2025 `grammar_point` | Verbatim, including any embedded line break (see [Edge cases](#edge-cases-carried-from-source)). |
| 8 | `examples` | 2025 `examples` | Sentences joined with a **real `\n`** (not `<br>`), so downstream code can `.split("\n")`. |
| 9 | `2010_code` | 2010 `code` | Verbatim (e.g. `4.01.4`). Empty if unmatched. |
| 10 | `2010_structure` | 2010 `structure` | The human-readable pattern (`即使……也……`). Empty if unmatched. |
| 11 | `2010_structure_english` | 2010 `english` | Gloss for `2010_structure`. Empty if unmatched. |
| 12 | `2010_wildcard` | 2010 `pattern` | The wildcard form, including `\|`-separated alternatives. Empty if unmatched. |
| 13 | `2010_review` | 2010 `review` | **Verbatim**, including the bank's own codes and hint words (`2.14.2 但是; 4.9.3 可是`). *Not* resolved — see below. Empty if unmatched. |
| 14 | `2010_example` | 2010 `example` | Verbatim. Empty if unmatched. |
| 15 | `2010_example_english` | 2010 `example_translation` | Verbatim (typos corrected via `corrections.csv`). Empty if unmatched. |
| 16 | `2010_lecture_url` | 2010 `url` | Verbatim. Empty if unmatched. |
| 17 | `scorer_score` | scorer | Best candidate score, 4 dp. Diagnostic only. |
| 18 | `scorer_status` | scorer | `matched` / `needs_review` / `unmatched` — the **scorer's** verdict, *before* adjudication. |
| 19 | `match_source` | pipeline | `auto` (score ≥ 0.85) or `adjudicated` (a decision produced the pairing). |
| 20 | `confidence` | `adjudications.csv` | `high` / `medium` / `low`. **Empty for `auto`** — inventing a confidence would misrepresent the scorer as a decision. |
| 21 | `rationale` | `adjudications.csv` | One line explaining the choice. Empty for `auto`. |

### Level normalisation

`level` is a plain integer per the agreed shape — **not** a
`ProficiencyLevel` object. It borrows `SCALES.hsk_2025`'s numeric ladder:

| Source `level` | Value |
|---|---|
| `HSK1` … `HSK6` | `1` … `6` |
| `HSK7-9` | `7` |

Implementation: `int(level.replace("HSK","").split("-")[0])`. The
`split("-")` matters — a bare `int()` raises on `HSK7-9`, which is exactly the
bug hit during the 2026-11-29 extraction.

### Edge cases carried from source

- **Embedded newline in `grammar_point`** — 2025 level 1, `id` 40 holds two
  grammar points in one cell (`副词、形容词作状语` ⏎ `表示时间、处所的词语作状语`).
  Carried verbatim; the row is flagged in the QA report. Do **not** silently
  split it (that changes the 2025 row count).
- **Embedded newline in 2010 `example_translation`** — 2010 level 3 `id` 124
  and level 4 `id` 265 are A/B dialogues. Carried verbatim.

## Matching algorithm

### 1. Normalisation

Both sides are normalised to a comparable skeleton. The two syllabi use
different notation for the same idea, so every variant maps to one marker.

| Step | Action |
|---|---|
| a | Replace Latin placeholder runs (`V`, `N`, `A`, `S`, `Q`, `X`, `V1`, `S2`, `DURATION`, `CLAUSE`) → `§`. The pattern must include trailing digits, so `V1` becomes **one** placeholder instead of a bare `V`. |
| b | Collapse a *run* of placeholder forms (`……`, `…`, `⋯`, `...`, `*`, **`#`**, and mixtures such as `……*`) → one `§` per slot. Runs collapse only when adjacent, so `N & N` keeps two slots. **`#` matters:** the 2010 bank writes numerals as `#` (`上 #`, `# 左右`, `第 # M N`), and leaving it out made those rows normalise to a bare word — `上 #` → `上` — which is how `上、下、里、外` wrongly matched "over #". |
| c | Drop all punctuation, brackets, whitespace, and disambiguation digits (`才4` → `才`, `由1` → `由`, `等2` → `等`). |

> **Implementation note (2026-11-29).** An earlier draft had a separate
> "strip trailing digits" step placed before the final filter. That step is
> dead code: nothing but CJK and `§` survives the filter, so digits disappear
> anyway. What is load-bearing is (a) including `[0-9]*` in the Latin-run
> pattern. The spec was corrected to match the implementation rather than
> keeping a step that only looked necessary.

### 1b. Alternative expansion

Each cell also yields variants, tried as additional candidates:

- inline `X/Y` alternatives are resolved by deleting the neighbouring CJK word
  and the slash, keeping the rest — `无论……，都/也……` gives
  `无论……都……` and `无论……也……`. Splitting the whole string on `/` would be
  wrong here, because the two readings share the trailing `……`;
- parentheticals yield both the full form and the form with the bracketed part
  removed — `（由于）……，因此……` gives both readings.


### 2. Candidate generation

For each 2025 row, generate variants of `grammar_point`:

- split on `、` and `，` to yield individual tokens;
- split on `/` to yield alternatives (`都/也` → `都`, `也`, and `都也`);
- expand or drop parentheses (`（没）有什么…` → with and without `没`);
- keep the whole cell as one variant.

For each **2025** row, generate variants from the cell itself:

- the whole cell as written;
- for a word-group cell (one containing `、`), each `、`-separated token as its
  own candidate — `场、顿、趟` yields `场`, `顿`, `趟`, so it can match the 2010
  row keyed on any one of them;
- inline `X/Y` and parenthetical expansions (see [1b](#1b-alternative-expansion)).

> **Splitting on `，` was tried and rejected.** The first draft split on both
> `、` and `，`, which cuts real patterns apart — `不是……，而是……` becomes a
> bare `不是……`, and bare words then win by accident. Only enumerations split.

> **A `、` cell is *only* its items.** The first draft also kept the cell spliced
> into one string, which invents a word the syllabus never listed: `左、右`
> spliced to `左右` then matched `# 左右` ("approximately") purely by
> coincidence. Enumeration cells contribute their items and nothing else.

For each **2010** row, generate variants from **`pattern` first**, then
`structure`:

- split `pattern` on `|` (`无论*都|不管*都` → two candidates);
- expand `/` alternatives the same way;
- keep `structure` itself as a candidate.

> **`pattern` is the true join key, not `structure`.** `structure` is
> human-readable prose (`无论/不管 Q 都`); `pattern` is the wildcard form
> (`无论*都`) and normalises to the same skeleton as the 2025 cell. Matching on
> `structure` alone is why the naive prototype kept missing connective pairs.

### 3. Scoring

For a normalised pair `(a, b)`:

1. If `a == b` → **1.0**.
2. **Gate:** the first CJK character must match, else **0.0**. This single rule
   eliminates the worst false positives (see below).
3. **Word rule (hard gate):** every Chinese word in the 2010 pattern must occur
   in the 2025 cell, in order, else **0.0**. The words are the maximal CJK runs,
   matched as an order-preserving *subsequence* so that fused bank notation still
   aligns (`V1了就 V2` vs `……了……就……`). `不仅` is not `不但`, and `但是` is not
   `可是`: those are synonyms, not the same pattern, and attaching one to the
   other invents a correspondence neither syllabus makes.

   > **Why subsequence, not substring.** The first version required each word as
   > a contiguous substring and rejected `……了……（就）……` ↔ `V1了就 V2`, because
   > the bank fuses `了…就` while 2025 separates them with an ellipsis. Matching
   > each word as an in-order subsequence keeps the rule while tolerating that
   > difference in spacing.
4. Otherwise:

```
seq  = SequenceMatcher(CJK(a), CJK(b)).ratio()      # content similarity
ph   = 1.0 if placeholders equal, 0.85 if ±1, else 0.6
len  = min(len(CJK(a)), len(CJK(b))) / max(...)

score = 0.65*seq + 0.20*ph + 0.15*len
```

The `ph` term is what distinguishes `即使……，也……` (2 placeholders) from a bare
`即使` — without it, short 2010 rows win by accident.

5. **Descriptive cells are not auto-matched.** A cell that *describes* a
   pattern instead of quoting it (`处所+有+数量短语+名词`, `主语+把+宾语+…`) leads
   with a slot label, so the leading-character gate compares 处 against the
   pattern's first real word. Relaxing the gate for `+` cells was implemented and
   **reverted**: it lifted such a row's score from 0.0 to 0.35 — still far below
   acceptance — and replaced "no candidate" with a *wrong* suggestion
   (`5.11.2 有所 V` for row 55). 82 of the 90 `+` cells score below 0.70 with the
   gate open, so the change lowered diagnostic quality without gaining matches.
   These rows are handled by adjudication instead.

6. **Single-character cap:** if the winning 2025 variant is **one** CJK
   character and the matched 2010 variant carries a slot, cap the score at
   **0.80**. A single Chinese character is too polysemous to auto-accept
   against a structural row — `上` matched "上 #" and `得` matched "得*"
   (must V) on one shared character. A bare 2010 word still matches exactly
   (`会、能` → `能`), which is correct. Capped rows go to adjudication.

7. **Bare-word penalty:** if `a` has ≥1 placeholder and `b` has none, multiply
   the score by **0.55**. A 2025 *pattern* must not attach to a 2010 row that
   is a single word — that is the exact shape of every false positive observed
   (`不是……，而是……` → bare `4.08.3 可不是！`, `无论……，都/也……` → bare
   `都 N`). The penalty does not apply in the other direction: a 2025 bare word
   attaching to a 2010 pattern (`敢` → `敢 V`) is the normal case.

### 3b. Calibration result (2026-11-29)

Calibrated against `scripts/grammar-match/gold.csv` — 42 hand-labelled rows,
6 per level, half drawn from the weakest-scoring rows and half at random:

| threshold | precision | recall |
|---|---|---|
| 0.70 | 0.80 | 0.84 |
| 0.75 | 0.89 | 0.76 |
| **0.85** | **0.94** | **0.68** |
| 0.90 | 0.94 | 0.68 |

0.85 is the chosen acceptance threshold: it admits one known-wrong row out of
15 accepted (`id` 528, `X了Y，Y了X` matching `3.07.1` because both reduce to the
CJK sequence `了了`; the correct `7-9.133 X了又Y，Y了又X` scores lower). That
trade is accepted because the alternative — scoring the full skeleton including
placeholders — was measured and does *not* fix that row while costing recall.

The deliberately low recall is by design: the remaining matches are recovered by
[LLM adjudication](#adjudication-llm-first-human-second), not by lowering the
bar and admitting false positives.

At the final settings the pipeline produces **304 matched** (195 automatic +
109 adjudicated) and **289 unmatched**, from 398 adjudicated decisions. The
drop from 358 is the word rule doing its job: those pairings named a different
word.

### 4. Acceptance and tie-breaking

Thresholds below are the calibrated ones from [3b](#3b-calibration-result-2026-11-29):

| Score | Status | Action |
|---|---|---|
| ≥ 0.85 | `matched` | Attach the 2010 payload |
| 0.70 – 0.85 | `needs_review` | Attach, but list in the QA report |
| < 0.70 | `unmatched` | Leave 2010 fields empty; list in the unmatched file |

Tie-break, in order: (1) same level (`hsk_2025_level == hsk_2010_level`),
(2) fewer placeholders on the 2010 side (more specific), (3) lower 2010 `id`.
Fixed ordering makes the output deterministic.

### 5. Why not token equality — measured evidence

These numbers come from the 2026-11-29 prototype over all 593 × 1,016 pairs.
They are the reason the algorithm is structure-aware rather than greedy.

| Strategy | Coverage | Problem |
|---|---|---|
| Exact match, whole cell only | 76/593 (12.8%) | Too low — 2025 cells are often word groups (`上、下、里、外、前、后`) |
| Exact match, any `、`-token | 256/593 (43.2%) | **Bad false positives** (below) |
| Structure-aware + leading-char gate | 117/593 (19.7%) at 1.0 | Higher precision, needs tuning |

Token-equality failures observed, all scoring 1.0 and all wrong:

- `无论……，都/也……` → `1.14.4 都 N` (correct: `4.11.3 无论/不管 Q 都`)
- `不是……，而是……` → `1.03.2 不是` (bare word beat the full pattern)
- `就是……，也……` → `5.A14 也` (correct: a `就是…也…` pattern)
- `连……也/都……，……更……` → `1.14.4 都 N`

**Synonym matching was the largest precision defect.** Scoring on function
alone paired different words: `不但……，而且……` was attached to
`不仅……也/还/而且……`, and `虽然……，可是……` to `虽然……但是`. Rewriting the
rule as a hard word gate removed 54 such pairings (358 → 304 matched) and
*raised* gold precision/recall, because the candidates it rejects were the ones
scoring high for the wrong reason.

**Examples are not a usable join key.** Across every 2025×2010 pair in HSK 4,
the highest example-sentence similarity was **0.48** — the two syllabi
paraphrase rather than reuse sentences. Pattern text is the only signal.

### 6. Uniqueness policy: what "reuse" means

Because each 2025 row chooses its best 2010 row **independently**, two different
2025 rows can pick the *same* 2010 row. That is what "reuse" means here: one 2010
pattern, its example sentence, and its lecture URL appear in more than one output
row.

Worked example — three 2025 rows all involving `就` may each score highest
against `4.02.4 (虽然/尽管) …… 却`, so all three output rows carry
`2010_code: 4.02.4`, the same `2010_example`, and the same
`2010_lecture_url`. The rows remain distinct on the 2025 side (`id`,
`grammar_point`, `category_*`); only the attached 2010 payload repeats.

**Decision: reuse is allowed.** The 2025 row is the unit of truth; forcing a
bijection would push `就`-style entries onto arbitrary near-matches just to
"free" a taken row. The cost is that the same lecture URL may appear on several
rows, which is acceptable for a lookup UI (each grammar point still resolves to
a relevant lecture) and cheaper than a wrong pairing.

Reuse is **counted and listed** in the QA report (`reused_2010_rows`), so it is
visible rather than hidden.

Rejected alternative: global greedy assignment with consumption. It trades
correctness on the 2025 side for tidiness on the 2010 side, and makes the
output order-dependent.

### 7. Unmatched rows

A row below threshold is **kept** with 2010-derived fields empty — never
dropped. The 2025 syllabus is the spine; a missing match is a gap in the
teaching payload, not a reason to lose the grammar point. Expected shape:
`"review": []`, `"hsk_2010_level": ""`, and empty strings for fields 9–11 and
13–15.

## Adjudication: LLM first, human second

Automatic scoring will leave a large tail (≈200 rows below the acceptance
threshold on the 2026-11-29 prototype). Those rows are not sent straight to a
human. **An LLM pass adjudicates them in-context first**, because the whole
problem fits comfortably in one context window: 593 rows total, and the full
1,609-row extraction was already read end-to-end during this spec's preparation.

**How the LLM pass works**

1. Input per row: the 2025 row (`grammar_point`, `category_*`, `examples`) plus
   the top **k = 5** 2010 candidates by score (their `code`, `structure`,
   `2010_structure`, `2010_structure_english`, `2010_example`) — not all 1,016 rows, so the decision is
   grounded in real alternatives.
2. Output per row, one line: `id, chosen_2010_code | none, confidence ∈ {high,
   medium, low}, rationale`.
3. Rules the LLM must follow: prefer a 2010 row whose pattern matches the 2025
   *function* (connective/subordinator type), not merely a shared character;
   reject a candidate when the only overlap is a bare functional word (`也`,
   `都`, `是`, `的`); return `none` rather than force a weak match.
4. The decisions are written to **`data/grammar/adjudications.csv`**, which is
   **committed and treated as an input**. The pipeline applies it
   deterministically, so a re-run never silently changes a decision. This is
   what keeps the output reproducible despite an LLM in the loop.

**What the human reviews**

Only two things, so the human is a reviewer rather than the primary labeller:

- every `low` and `medium` confidence decision (expected to be a small subset);
- a **10% random sample** of `high` confidence decisions, as a trust check on
  the LLM pass.

If that sample shows a high error rate, the LLM thresholds tighten and the
sample grows — the human workload scales with measured accuracy, not with the
number of rows.

**What the LLM pass must not do:** rewrite 2010 prose, fix source typos, or
invent a 2010 candidate that does not exist. It only chooses among real rows or
returns `none`.


## Source corrections

The raw syllabi are third-party data and stay verbatim. Typos are corrected at
the output stage from **`data/grammar/corrections.csv`**, one row per fix:

```
year,key,field,original,corrected,note
2010,206,example_translation,to job every day,to jog every day,wrong word: jog not job
2025,288,examples,別,别,traditional form of 别 in a simplified-script example
```

- `key` is the **row id** (2010 `id` or 2025 `id`), not the code. Codes are not
  unique — several 2010 rows share `5.36.2` — so a code-keyed correction fires
  against the wrong row or silently matches nothing.
- `original` is an exact substring; `corrected` replaces it.
- Applying happens on emit, so a corrected 2010 row is corrected every time it
  is reused by another 2025 row.

**A correction that should have fired and did not is an error**, not a warning:
it means the source text changed or the substring was mistyped. `merge.py` exits
non-zero on that, and distinguishes it from a correction whose row never matched
any 2025 row (`not_applicable` — harmless, since the row is absent from the
output). `validate.py` additionally asserts that no corrected original string
survives anywhere in the deliverable.

Current state: 12 corrections defined, 5 reach the deliverable (7 row-level
fixes), 7 target rows that no 2025 row matched.

## `2010_review` is carried verbatim

The 2010 `review` column is a cross-reference written by the source author, in
the bank's own notation: `2.14.2 但是; 4.9.3 可是`, sometimes with no code at all
(`第10课课文4 等`, `甚至`).

An earlier draft resolved these into 2025 `id`s with a second pass. **That was
removed on review**: the resolution was lossy — it dropped 29 references it
could not map (section-level codes like `5.4`, free text, and codes no 2025 row
matched) and rewrote the rest into ids that no longer showed what the author
actually wrote. `2010_review` now reproduces the source cell exactly, so a
reader can trace a reference back to the bank.

Consequences:

- The pipeline is a **single pass**; no code → id map is needed.
- References are unpadded (`3.6.3`), while bank codes are padded (`3.06.3`).
  Consumers comparing them must normalise the middle segment; the validator does.
- `validate.py` checks that every *full* code referenced in `2010_review` exists
  in the bank. Section-level references (`5.4`) and free text are counted and
  reported, not treated as errors.

## Formatting and determinism

- UTF-8, **no BOM**, LF line endings, RFC 4180 quoting.
- `examples` keeps real `\n` inside the quoted cell.
- `review` is a compact JSON array in the cell (`[]`, `[12,45]`).
- Rows sorted by 2025 `id` ascending; columns in the fixed 15-field order.
- Re-running on unchanged inputs must reproduce a byte-identical file.

## Validation and acceptance criteria

The run is accepted only when **all** hold:

1. Merged file has exactly **593** rows and **21** columns: the 16 core fields
   in the documented order, then the 5 provenance columns. The per-level files
   sum to the same 593 with the per-level counts above.
2. Every `id` is unique and present in exactly one source level file.
3. `hsk_2025_level` matches the source level of that `id`.
4. Every non-empty `2010_code` exists in a 2010 input, `hsk_2010_level` equals
   that 2010 row's normalised level, and `2010_structure` matches one of that
   code's rows.
5. `examples` is non-empty for 100% of rows and contains at least one sentence.
6. Every *full* code referenced in `2010_review` exists in the 2010 bank after
   section-number normalisation (`3.6.3` → `3.06.3`). Section-level references
   and free text are counted, not rejected.
7. Every row either has a `2010_code` or appears in the unmatched file, and the
   counts reconcile exactly:
   `rows(total) = rows(auto_matched) + rows(adjudicated_matched) + rows(unmatched)`.
8. `adjudications.csv` covers every row that fell below the automatic threshold,
   exactly once, and every `chosen_2010_code` in it exists in a 2010 input.
9. Hand-checked gold pairs pass: `333↔4.01.4`, `280↔4.16.4`,
   `313↔4.03.4`, plus the negative case `不是……，而是……` must **not** resolve
   to `1.03.2`.
10. Re-running produces a byte-identical merged file — including after a fresh
    checkout, since `adjudications.csv` and `corrections.csv` are committed
    inputs rather than regenerated at run time.
11. No `original` string from `corrections.csv` survives anywhere in the
    deliverable, and every correction targeting an emitted row fired.
12. Provenance is consistent: every `adjudicated` row has a decision, its
    `2010_code` equals that decision's `chosen_code`, and it
    carries a `confidence`; every `auto` row has no decision and an empty
    `confidence`.
13. Every matched row satisfies the word rule: some row of its 2010 code
    contains all the 2010 words in the 2025 cell.

## Workplan

Each item is one commit. Item 2 must not merge before item 1's tests pass.

### 0. Land the sources and the extraction step

Move the two raw CSVs to `data/grammar/source/` and the 14 per-level files to
`data/grammar/extracted/`, with a scripted extraction step (already validated:
0 field mismatches, md5-stable re-runs).

- **Acceptance**: `data/grammar/source/` holds the two raw files verbatim;
  re-running extraction reproduces the committed `extracted/` files byte for
  byte; the same files are committed in the `zerotohero-python-server` repo.
- **Commit** (in that repo): `data: add HSK grammar syllabi and per-level extraction`

### 1. Scaffold the pipeline and the normaliser

Create `scripts/grammar-match/` with `normalize.py` (steps a–e above),
`match.py`, `run_match.py`, and `test_match.py`.

- **Acceptance**: unit tests cover placeholder mapping (`*`, `……`, `V1`), digit
  stripping (`才4`→`才`, `由1`→`由`), `HSK7-9`→`7` level parsing, and the
  `pattern`-splitting on `|`. Tests fail loudly on the `int("HSK7-9")` bug.
- **Commit**: `scripts: add HSK grammar-match normaliser and tests`

### 2. Matching engine, per-level output, threshold calibration

Implement candidate generation, scoring, tie-breaking, and per-level
`-matched.csv` output with `match_score` / `match_status`.

- **Acceptance**: all seven per-level files produced; score distribution
  reported; thresholds calibrated against a **hand-labelled gold set of ≥40
  rows** (stratified across levels) with precision/recall for each threshold
  recorded in the QA report. The gold set is committed with the script.
- **Commit**: `scripts: match 2025 HSK grammar points against the 2010 bank`

### 3. LLM adjudication of the unmatched tail

Run the in-context adjudication pass described in
[Adjudication](#adjudication-llm-first-human-second) over every row below the
acceptance threshold, and write `data/grammar/adjudications.csv`.

- **Acceptance**: every row below threshold has exactly one decision line
  (`chosen_2010_code` or `none`, confidence, rationale); the file is committed
  as an input; the pipeline applies it deterministically and re-running with an
  unchanged `adjudications.csv` reproduces identical output.
- **Commit** (in the data repo): `data: add LLM adjudications for unmatched HSK grammar points`

### 4. Pass-2 `review` resolution and merge

Implement code→id map, `review` resolution, and the merged deliverable.

- **Acceptance**: all ten acceptance criteria above pass; merged file is
  exactly 15 columns; `review` values all resolve to real ids.
- **Commit**: `scripts: resolve HSK grammar cross-references and merge levels`

### 5. QA report and human trust-check

Produce the side report: unmatched rows, confidence distribution, duplicate 2010
reuse, unresolved `review` codes, and the source-typo list. A human then reviews
every `medium`/`low` decision plus a 10% sample of `high` decisions.

- **Acceptance**: the sample's error rate is recorded in the report; if it
  exceeds 10%, the LLM thresholds tighten and item 3 is re-run before item 4's
  output is accepted.
- **Commit** (in the data repo): `data: record HSK grammar match QA results`

### 6. Documentation fallout

Record the data location in the backend repo's docs and confirm this spec's
Open Questions are all resolved.

- **Acceptance**: `npm run check:docs` passes; the spec's status can move to
  `complete`.
- **Commit**: `docs: close SPEC-116 open questions`

## Resolved decisions

| # | Question | Decision |
|---|---|---|
| 1 | Where does the deliverable live? | `zerotohero-python-server/data/grammar/`, beside `data/dictionaries/`. Sources in `source/`, intermediates in `extracted/` and `matched/`, deliverable at the top. Committed in the **backend repo**. |
| 2 | Human or LLM adjudication first? | **LLM first** (in-context, 593 rows fit), then a human reviews only `medium`/`low` decisions plus a 10% sample of `high`. Decisions are committed as an input so the run stays deterministic. |
| 3 | Is 2010-row reuse acceptable? | **Yes** — see [Uniqueness policy](#6-uniqueness-policy-what-reuse-means). One 2010 row may back several 2025 rows; reuse is counted in the QA report. |
| 4 | Rename the 2010 code column? | Initially kept as `hsk_standard_course_2016_code` (HSK Standard Course is the Jiang Liping 2016 book). **Superseded 2026-11-29:** the whole 2010 payload now carries a `2010_` prefix — `2010_code`, `2010_structure`, `2010_structure_english`, `2010_wildcard`, `2010_review`, `2010_example`, `2010_example_english`, `2010_lecture_url` — so provenance is visible from the header alone. |
| 5 | Commit the source CSVs? | **Yes**, together with the derived data, separated into `source/` vs `extracted/` vs `matched/`. |

## Open Questions

None blocking. One caveat still standing:

1. **The merged file does not join to `data/dictionaries/hsk_standard_course.csv`.**
   That file keys grammar points by `book, lesson, dialog` (e.g. `3, 18, 3`) and
   has zero `x.y.z` codes, while `2010_code` holds `4.01.4`-style values. The two
   therefore cannot be joined today. If the Grammar feature needs the Standard
   Course examples, the join has to be built separately on
   `2010_structure`/`2010_wildcard` text — worth deciding when the feature is
   specced, not now.

## Implementation result (2026-11-29)

Delivered as specced, with the numbers below. The full detail lives in
`zerotohero-python-server/data/grammar/matched/QA.md`; this section records
what the spec promised versus what shipped.

| | |
|---|---|
| Rows | 593 |
| Matched | 304 (195 automatic ≥ 0.85, 109 adjudicated) |
| Unmatched | 289 |
| Adjudication decisions | 398 |
| Reused 2010 rows | 73 |
| Unresolved `review` refs | 29 distinct |
| Gold-set precision / recall at 0.85 | 0.93 / 0.78 |
| Acceptance criteria | 10 of 10 pass, including byte-identical re-run |

Three defects were found by running the pipeline, not by reading it, and all
three are now fixed and covered by the spec:

1. `#` was not treated as a placeholder, so 2010 rows like `上 #` normalised to
   a bare word and matched unrelated 2025 rows at 1.0.
2. An enumeration cell (`左、右`) was also compared spliced (`左右`), inventing a
   word and colliding with `# 左右` ("approximately").
3. Single-character items were auto-accepted against structural rows; they are
   now capped at 0.80 and adjudicated.

The calibration was re-run after each change. Precision held at 0.93 while
recall fell from 0.68 to 0.64 — the intended direction, since the tail is
recovered by adjudication rather than by lowering the bar.

**Still open:** the human trust-check (a sample of high-confidence decisions is
listed in `QA.md`) has not been performed. The QA report was produced by the
same process that made the decisions, so it cannot substitute for that review.

## Risks

- **Match quality, not match count, is the risk.** Token equality reaches 43%
  coverage while being visibly wrong; a high match rate is not evidence of a
  good mapping. Precision must be measured against the gold set, not inferred
  from coverage.
- **The 2025 and 2010 taxonomies are not isomorphic.** 593 vs 1,016 rows with
  different granularity means some 2025 rows have no genuine counterpart, and
  some 2010 rows are being reused. Percentage unmatched is a property of the
  data, not a defect.
- **Source typos.** Corrected only where `corrections.csv` says so, and only
  for rows that reach the output. Typos in 2010 rows no 2025 row matched remain
  in `extracted/` — harmless for the deliverable, but a consumer reading the
  2010 files directly would still see them.
- **Silent drift on re-run.** Threshold or normaliser changes alter the mapping
  without touching source data. The QA report, the committed gold set, and the
  committed `adjudications.csv` are the regression guard — keep them in sync
  with the scorer.
- **Cross-repo coupling.** The script lives in the monorepo but writes into the
  backend repo. A path typo silently writes to the wrong tree, so the script
  must fail loudly when its output root is not inside `data/grammar/`.

## Naming

All 2010-derived columns share a `2010_` prefix, so a reader can tell the
syllabus a field came from without consulting this document:

| Column | Source | Note |
|---|---|---|
| `2010_code` | 2010 `code` | HSK Standard Course (Jiang Liping, 2016) numbering. Does **not** join to `data/dictionaries/hsk_standard_course.csv`, which uses `book/lesson/dialog` (see Open Question 1). |
| `2010_structure` | 2010 `structure` | Human-readable pattern. |
| `2010_structure_english` | 2010 `english` | Gloss for the above. |
| `2010_wildcard` | 2010 `pattern` | Wildcard form used as the matching key. |
| `2010_review` | 2010 `review` | Bank codes, verbatim. |
| `2010_example` | 2010 `example` | |
| `2010_example_english` | 2010 `example_translation` | |
| `2010_lecture_url` | 2010 `url` | Chinese Zero to Hero lecture link; the URL's course id varies by level (`281078` for HSK 4). |

The `2016` in the source's own name refers to the book, not to the lecture's
year.

