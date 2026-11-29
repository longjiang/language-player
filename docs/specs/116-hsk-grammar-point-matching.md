# SPEC-116: HSK Grammar Point Matching — 2025 ↔ 2010

## Metadata

- **Spec ID**: SPEC-116
- **Feature**: Match every HSK 2025 grammar point to its best HSK 2010
  counterpart and emit one merged dataset
  (`hsk-2025-grammar-matched.csv`) covering all seven levels
- **Status**: draft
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
  "hsk_standard_course_2016_code": "4.01.4",
  "pattern": "即使*也*",
  "english": "even if…, still…",
  "review": [],
  "example": "即使冬天很冷，他也每天去操场跑步。",
  "example_translation": "Even if it’s very cold in winter, he still goes to the playground to job every day.",
  "czh_2016_lecture_url": "https://chinesezerotohero.teachable.com/courses/281078/lectures/4332387"
}
```

## Goals

- Produce `hsk-2025-grammar-matched.csv`: **593 rows**, all seven 2025 levels,
  in the 14-field shape above, deterministic and diffable.
- Make the match decision **auditable** — every row carries a score and a
  status in a side report, so a human can review borderline cases.
- Keep the pipeline **re-runnable**: new source CSVs in, same-shape output out.

## Non-goals

- No database table, API endpoint, or UI in this spec. This produces a CSV
  artifact only.
- No translation of Chinese category labels (values stay in Chinese).
- No editorial rewriting of 2010 English glosses or example translations —
  including known source typos (e.g. "to job" for *to jog*), which are copied
  verbatim and reported rather than silently fixed.
- Not a strict 1:1 bijection. See [Uniqueness policy](#6-uniqueness-policy).

## Inputs

All inputs are the per-level CSVs already extracted from the two source files:

| Set | Path pattern | Rows |
|---|---|---|
| 2025 | `tmp/grammar/hsk-2025-grammar-level-{1..6,7-9}.csv` | 593 |
| 2010 | `tmp/grammar/hsk-2010-grammar-level-{1..6,7-9}.csv` | 1,016 |

Per-level row counts (2025): 70 / 78 / 96 / 95 / 70 / 50 / 134.
Per-level row counts (2010): 59 / 61 / 78 / 171 / 209 / 114 / 324.

⚠️ **`tmp/` is gitignored** (`.gitignore:70`), so these inputs are not in the
repository. The pipeline therefore needs a documented acquisition step before
it can run on a clean clone — see [Open Questions](#open-questions). This spec
does not commit the source CSVs.

## Outputs

| File | Contents |
|---|---|
| `tmp/grammar/hsk-2025-grammar-level-{N}-matched.csv` | One per level; 14 columns **plus** `match_score` and `match_status` |
| `tmp/grammar/hsk-2025-grammar-matched.csv` | The merged deliverable: exactly the 14 columns, all levels |
| `tmp/grammar/hsk-2025-grammar-matched-report.csv` | QA side report: `id, matched_code, match_score, match_status, reason` |
| `tmp/grammar/hsk-2025-grammar-matched-unmatched.csv` | Rows with no acceptable match, for manual adjudication |

Diagnostics live **outside** the deliverable so the final CSV stays exactly the
14 agreed fields.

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
| 9 | `hsk_standard_course_2016_code` | 2010 `code` | Verbatim (e.g. `4.01.4`). Empty if unmatched. |
| 10 | `pattern` | 2010 `pattern` | Verbatim, including `\|`-separated alternatives. Empty if unmatched. |
| 11 | `english` | 2010 `english` | Verbatim. Empty if unmatched. |
| 12 | `review` | 2010 `review` | Resolved to **2025 ids** — see [Two-pass resolution](#two-pass-review-resolution). Serialised as a compact JSON array (`[]`, `[12,45]`). |
| 13 | `example` | 2010 `example` | Verbatim. Empty if unmatched. |
| 14 | `example_translation` | 2010 `example_translation` | Verbatim. Empty if unmatched. |
| 15 | `czh_2016_lecture_url` | 2010 `url` | Verbatim. Empty if unmatched. |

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
| a | Put `……`, `...`, `…`, `⋯` and `*` → placeholder marker `§` |
| b | Replace Latin placeholder runs (`V`, `N`, `A`, `S`, `Q`, `X`, `V1`, `S2`, `DURATION`, `CLAUSE`) → `§` |
| c | Strip disambiguation digits attached to CJK (`才4` → `才`, `由1` → `由`, `等2` → `等`) |
| d | Drop all remaining punctuation, brackets, and whitespace |
| e | Collapse repeated placeholders (`§§` → `§`) |

Order matters: **(b) before (c)** so `V1` becomes a placeholder rather than
`V`. Steps (b) and (c) are what make `才4、就5、并1` comparable to a 2010 row
keyed on `才`.

### 2. Candidate generation

For each 2025 row, generate variants of `grammar_point`:

- split on `、` and `，` to yield individual tokens;
- split on `/` to yield alternatives (`都/也` → `都`, `也`, and `都也`);
- expand or drop parentheses (`（没）有什么…` → with and without `没`);
- keep the whole cell as one variant.

For each 2010 row, generate variants from **`pattern` first**, then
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
3. Otherwise:

```
seq  = SequenceMatcher(CJK(a), CJK(b)).ratio()      # content similarity
ph   = 1.0 if placeholders equal, 0.85 if ±1, else 0.6
len  = min(len(CJK(a)), len(CJK(b))) / max(...)

score = 0.65*seq + 0.20*ph + 0.15*len
```

The `ph` term is what distinguishes `即使……，也……` (2 placeholders) from a bare
`即使` — without it, short 2010 rows win by accident.

### 4. Acceptance and tie-breaking

Provisional thresholds, to be calibrated in workplan item 2:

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

**Examples are not a usable join key.** Across every 2025×2010 pair in HSK 4,
the highest example-sentence similarity was **0.48** — the two syllabi
paraphrase rather than reuse sentences. Pattern text is the only signal.

### 6. Uniqueness policy

**Default: independent choice — a 2010 row may be attached to more than one
2025 row.** The 2025 row is the unit of truth; forcing a bijection would push
`就`-style entries onto arbitrary near-matches to "free" them. Duplicates are
counted and listed in the QA report so the reuse is visible, not hidden.

Rejected alternative: global greedy assignment with consumption. It trades
correctness on the 2025 side for tidiness on the 2010 side, and makes the
output order-dependent.

### 7. Unmatched rows

A row below threshold is **kept** with 2010-derived fields empty — never
dropped. The 2025 syllabus is the spine; a missing match is a gap in the
teaching payload, not a reason to lose the grammar point. Expected shape:
`"review": []`, `"hsk_2010_level": ""`, and empty strings for fields 9–11 and
13–15.

## Two-pass `review` resolution

`review` cannot be resolved in the same pass that creates the matches: it is a
cross-reference to **other 2010 codes**, and the code → 2025 `id` map does not
exist until matching is done.

**Pass 1 — match.** Match all 593 rows, write per-level files and the code map
`{2010 code → 2025 id}`.

**Pass 2 — resolve.** For each matched 2010 row, parse `review`. Its cells look
like `2.14.2 但是\n4.9.3 可是` — a code, a space, then a hint word. Rules:

1. Split on newlines (the extracted 2010 CSVs already joined these with `; `).
2. Take the **leading code token** from each entry; ignore the hint word.
   Hint words (`但是`, `却`, `通过, 经过`) are not needed for the mapping and
   contain commas that break naive parsing.
3. Look each code up in the pass-1 map; emit the 2025 `id` as an integer.
4. Sort ascending, de-duplicate.
5. Codes with no 2025 match are **dropped from `review`** and listed in the QA
   report as `unresolved_review_codes` — keeping the column strictly
   `int[]` rather than mixing in raw strings.
6. A row whose `review` is empty gets `[]`.

Example: 2025 `id` 333 matched 2010 `id` 206, whose `review` is empty → `[]`.

## Formatting and determinism

- UTF-8, **no BOM**, LF line endings, RFC 4180 quoting.
- `examples` keeps real `\n` inside the quoted cell.
- `review` is a compact JSON array in the cell (`[]`, `[12,45]`).
- Rows sorted by 2025 `id` ascending; columns in the fixed 14-field order.
- Re-running on unchanged inputs must reproduce a byte-identical file.

## Validation and acceptance criteria

The run is accepted only when **all** hold:

1. Merged file has exactly **593** rows and the 14 columns in order; the
   per-level files sum to the same 593 with the per-level counts above.
2. Every `id` is unique and present in exactly one source level file.
3. `hsk_2025_level` matches the source level of that `id`.
4. Every non-empty `hsk_standard_course_2016_code` exists in a 2010 input, and
   `hsk_2010_level` equals that 2010 row's normalised level.
5. `examples` is non-empty for 100% of rows and contains at least one sentence.
6. Every integer in `review` exists as an `id` in the merged file.
7. Unmatched rows are enumerated in the unmatched file; the count in the report
   equals `rows(total) − rows(matched) − rows(needs_review)`.
8. Hand-checked gold pairs pass: `333↔4.01.4`, `280↔4.16.4`,
   `313↔4.03.4`, plus the negative case `不是……，而是……` must **not** resolve
   to `1.03.2`.
9. Re-running produces a byte-identical merged file.

## Workplan

Each item is one commit. Item 2 must not merge before item 1's tests pass.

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

### 3. Pass-2 `review` resolution and merge

Implement code→id map, `review` resolution, and the merged deliverable.

- **Acceptance**: all nine acceptance criteria above pass; merged file is
  exactly 14 columns; `review` values all resolve to real ids.
- **Commit**: `scripts: resolve HSK grammar cross-references and merge levels`

### 4. QA report and borderline adjudication

Produce the side report: unmatched rows, `needs_review` rows, duplicate 2010
reuse, unresolved `review` codes, and the source-typo list.

- **Acceptance**: every `needs_review` row is either manually confirmed or
  re-classified; the final report states matched / needs_review / unmatched
  counts per level.
- **Commit**: `docs: record HSK grammar match QA results`

### 5. Documentation fallout

Link this spec from `docs/README.md`, and if the artifact is ever promoted to
tracked data, record the decision (currently `tmp/` is gitignored).

- **Acceptance**: `npm run check:docs` passes; README row present.
- **Commit**: `docs: index SPEC-116`

## Open Questions

1. **Where should the deliverable live permanently?** `tmp/` is gitignored, so
   `hsk-2025-grammar-matched.csv` cannot be committed where it currently lands.
   Recommended: keep it in `tmp/grammar/` until a consumer exists, then promote
   to a tracked data directory in the same change that introduces the consumer.
2. **Should unmatched rows be adjudicated by a human or by an LLM pass?**
   Recommended: human for the first run (expected ~200 rows below 0.70), and
   only add automation once the gold set proves the scorer's precision.
3. **Is reuse of a 2010 row acceptable in the shipped data?** Recommended: yes
   (see [Uniqueness policy](#6-uniqueness-policy)), with the QA report showing
   the reuse count.
4. **Does the column name `hsk_standard_course_2016_code` mislead?** The value
   (`4.01.4`) is an **HSK 2010 syllabus code**, not an HSK Standard Course
   book/lesson/dialog triple (that lives in `hsk_curriculum`). Recommended:
   rename to `hsk_2010_code` before this schema ships; deferred here because
   the output shape was fixed by the requester.
5. **Keep source CSVs under version control?** Without them the pipeline is
   unrunnable from a clean clone. Recommended: yes — commit the raw
   `hsk-2010-grammar.csv` / `hsk-2025-grammar.csv` under a tracked `data/`
   directory, since both are third-party syllabi lists rather than user data.

## Risks

- **Match quality, not match count, is the risk.** Token equality reaches 43%
  coverage while being visibly wrong; a high match rate is not evidence of a
  good mapping. Precision must be measured against the gold set, not inferred
  from coverage.
- **The 2025 and 2010 taxonomies are not isomorphic.** 593 vs 1,016 rows with
  different granularity means some 2025 rows have no genuine counterpart, and
  some 2010 rows are being reused. Percentage unmatched is a property of the
  data, not a defect.
- **Source typos propagate.** The 2010 English glosses are copied verbatim
  ("to job" for *to jog*). Any consumer displaying them to learners inherits
  the error.
- **Silent drift on re-run.** Threshold or normaliser changes alter the mapping
  without touching source data. The QA report and the committed gold set are
  the regression guard — keep them in sync with the scorer.

## Naming caveats

Two field names encode a provenance that the data does not support; both are
kept because the output shape was fixed explicitly:

- `hsk_standard_course_2016_code` → HSK **2010** syllabus code (see Open
  Question 4).
- `czh_2016_lecture_url` → a Chinese Zero to Hero lecture link; the `2016` does
  not describe the lecture's year, and course ids vary by level
  (`281078` for HSK 4).
