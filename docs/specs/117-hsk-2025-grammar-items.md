# SPEC-117: HSK 2025 Grammar Items — Atomic Splitting

## Metadata

- **Spec ID**: SPEC-117
- **Feature**: Split every multi-item HSK 2025 grammar cell into atomic items
  (`需要、该、应该、愿意、得` → `152.01 需要`, `152.02 该`, …), producing a new
  `hsk-2025-grammar-items` table that can be matched to the 2010 bank one item
  at a time
- **Status**: draft
- **Created**: 2026-11-29
- **ROADMAP Phase**: Phase 5: Content Features
- **Supersedes**: [SPEC-116](116-hsk-grammar-point-matching.md) — the row-level
  matching approach, archived under `data/grammar/archive/`
- **See also**:
  - [SPEC-116](116-hsk-grammar-point-matching.md) — what was tried and why the
    row-level approach ran out of precision
  - `data/grammar/README.md` in the backend repo — directory layout

## Why: what SPEC-116 established

SPEC-116 matched whole 2025 rows to whole 2010 rows and reached **304 of 593**
matched, with gold precision 0.93 / recall 0.78. The diagnosis is the reason
for this spec: **many 2025 rows are not grammar points at all, they are
enumerations of several points.**

`需要、该、应该、愿意、得` (id 152) is one row containing five modal verbs. A
single 2010 row can describe at most one of them, so the matcher had to either

- pick one arbitrary member (which the deliverable then presents as if the row
  were about that member), or
- settle for a "representative" row whose example and gloss describe a different
  member than the reader is looking at.

The same shape recurs throughout the list: 131 of 593 rows contain `、`.
Splitting first, then matching per item, removes the ambiguity instead of
guessing through it.

## Goals

- Produce `hsk-2025-grammar-items.csv`: one row per **atomic grammar item**,
  deterministically derived from the 593 source rows.
- Make every split decision **auditable**: the output records, per row, whether
  it was split, left alone, or deliberately exempted, and why.
- Preserve traceability: every item names the parent row and the parent's
  verbatim cell, so nothing is lost by splitting.

## Non-goals

- **No matching in this spec.** The 2010 bank is not consulted; that is a
  follow-up spec and deliberately deferred so the item table can be reviewed on
  its own.
- No re-extraction of the source. `extracted/hsk-2025-grammar-level-*.csv`
  remains the input.
- No changes to `source/` — the raw syllabi stay verbatim, as in SPEC-116.
- No splitting of `，`, `/` or `+` cells (see [Which cells split](#which-cells-split)).

## Input

| Path | Rows |
|---|---|
| `data/grammar/extracted/hsk-2025-grammar-level-{1..6,7-9}.csv` | 593 |

Per-level: 70 / 78 / 96 / 95 / 70 / 50 / 134.

## Output

`data/grammar/hsk-2025-grammar-items.csv`

| Field | Type | Meaning |
|---|---|---|
| `id` | text | `152.01` for a split item; the plain parent id (`152`) when the row was not split. Two-digit index, so a list may grow past nine. |
| `parent_id` | int | The source row's `id` (152). |
| `item_index` | int | 1-based position within the parent (`1` for unsplit rows). |
| `item_count` | int | How many items the parent produced (`1` for unsplit rows). |
| `split_policy` | text | `split` · `single` · `exempt` — see below. |
| `grammar_point` | text | The atomic item, cleaned: qualifier removed, sense digit removed, surrounding whitespace trimmed. |
| `source_grammar_point` | text | The parent cell, **verbatim** — so an item can always be traced back. |
| `qualifier` | text | The shared prefix when the cell had one (`专用名量词`), else empty. |
| `sense_index` | int | The homonym sense that was stripped (`才4` → `4`), else empty. |
| `hsk_2025_level` | int | From the parent (`HSK7-9` → `7`). |
| `category_1` | text | Parent `category`. |
| `category_2` | text | Parent `subcategory`. |
| `category_3` | text | Parent `detail`. |
| `examples` | text | The parent's examples, joined with `\n`. Shared by every item of that parent — see the caveat below. |

### The `examples` caveat

Examples belong to the **parent**, not to individual items, and there is no
reliable way to attribute a sentence to one member of an enumeration. Every item
inherits the full set, so `152.01 需要` and `152.05 得` carry the same sentences.
A later pass could attribute them, but guessing now would silently misattribute
example sentences, which is worse than repeating them.

## Which cells split

`、` is the only separator that denotes a list. The other punctuation in these
cells carries grammar, not enumeration:

| Separator | Cells | Why it is not an item separator |
|---|---|---|
| `、` | 131 | The enumeration separator. Split (except exemptions below). |
| `，` | 106 | Clause punctuation inside one pattern (`不是……，而是……`). Splitting produces fragments. |
| `/` | 82 | Alternatives inside one slot (`都/也`). |
| `+` | 90 | A template (`主语+把+宾语`), not a list. |
| `：` | 45 | Introduces a qualifier or a pattern; handled per the rules below. |

### `split_policy` values

- **`split`** — the cell contained `、` and was split into items.
- **`single`** — the cell contained no `、`; it is already atomic and passes
  through unchanged (`id` keeps the plain parent id).
- **`exempt`** — the cell contains `、` but the `、` belongs to a **description**
  rather than a list. Kept whole, one row, with the reason recorded.

### The 14 exempt cells

Splitting these produces fragments, not grammar points:

| Parent ids | Shape | Example |
|---|---|---|
| 35, 36, 37, 38, 39, 40, 117, 202 | Sentence-component descriptions | `名词、代词或名词性短语作主语` |
| 135, 392 | Prose descriptions | `强调时间、地点、方式、动作者` |
| 69, 339 | List ending in `表示法` / `的表示法` | `小数、分数、百分数、倍数的表示法` |
| 338 | `、` inside quotation marks | `用“大约、左右、前后”表示概数` |
| 388 | Qualifier list before a `+` template | `表示存在、具有：主语+有+着+宾语` |

The rationale per row is written into the output as `split_policy=exempt` plus
the parent's verbatim cell, so a reviewer can see the decision rather than
infer it. The exemption list lives in the splitter as data, not as code.

## Splitting rules

For a `split` cell, in this order:

1. **Separate the qualifier.** If the cell contains `：`, everything before it
   is the `qualifier` (stored without the colon) and only the part after it is
   split. `专用名量词：本、个、家` → qualifier `专用名量词`, items `本`, `个`, `家`.
2. **Split on `、`.**
3. **Trim** each item; drop empties (a trailing `、` produces one).
4. **Strip the sense digit.** A digit (or digits) immediately following a CJK
   character is the homonym sense, not part of the word: `才4` → `才` with
   `sense_index=4`. `了2 ` (with a stray space) → `了`, sense `2`.

   The same rule applies to a **single** (unsplit) cell, because the marker
   occurs there too: `都1` → `都`, `再1` → `再`, `从1` → `从`. It is *not*
   applied to cells carrying template markers (`+`, `：`, `…`, quotes, brackets,
   `/`), where the digit is a slot or numbering marker and stripping it would
   corrupt the cell — `主语+动词+宾语1+宾语2` must keep both slot numbers, and
   `主谓句1：动词谓语句` must keep its numbering.
5. Keep everything else verbatim: parentheticals (`有（一）点儿`,
   `沿（着）`), slash alternatives inside an item (`二/两`), and the prefix /
   suffix dashes that are part of the item (`—们`, `小—`, `超—`).

### Why the sense digit is stripped, not kept

The 2010 bank has `才`, never `才4`. Keeping the digit in `grammar_point` would
guarantee that no item whose source marks a sense can ever match, and the digit
is a disambiguation aid rather than part of the word. It is preserved in
`sense_index`, so nothing is lost.

### The one source defect — and it is upstream

id **160** reads `…、段、头、句公斤、斤…`: the separator between `句` and
`公斤` is missing, so a naive split yields a nonsense item `句公斤`.

**This is not a defect in our extraction.** The official syllabus page at
<https://www.chinesetest.cn/syllabus> renders the same cell for Level 3 → 词类 →
量词 → 名量词 as:

> 专用名量词：把、双、张、种、层、封、页、辆、节、所、班、段、头、句公斤、斤、角、毛、刻、米

so the missing `、` is present in the publisher's own dataset, almost certainly
an OCR artefact from whichever printed list it was digitised from. Our
`extracted/` copy is faithful; the upstream record is wrong.

That distinction decides the treatment: a parsing bug would be fixed in the
splitter, but corrupt upstream data must not be silently repaired. The splitter
applies a **recorded correction** (`句公斤` → `句、公斤`) through the same
`corrections.csv` mechanism SPEC-116 introduced, so the fix is a committed,
reviewable data entry with `source/` and `extracted/` left verbatim.

This is the only such defect across the 131 cells. If the upstream page is
corrected later, the correction simply stops applying and the splitter reports
it as `not_applicable` rather than failing.

## Determinism and formatting

- UTF-8, no BOM, LF line endings, RFC 4180 quoting.
- Rows sorted by `parent_id` ascending, then `item_index` ascending.
- Re-running on unchanged inputs must reproduce a byte-identical file.
- Leading zeros in `id` are data, not formatting: `152.01`, not `152.1`.

## Validation and acceptance criteria

1. `id` is unique across the table and matches `^[0-9]+$` or `^[0-9]+\.[0-9]{2}$`.
2. Every `parent_id` in the four-digit sense exists in the 2025 source, and
   `parent_id` groups are contiguous and start at `item_index` 1.
3. `item_count` equals the number of rows sharing that `parent_id`.
4. `split_policy=single` implies `item_count=1` and `id == parent_id`.
   `split_policy=exempt` implies `item_count=1` and the row's `grammar_point` is
   byte-identical to `source_grammar_point`.
5. Every `split_policy=split` parent produced ≥2 items, and no **split** item
   contains `、`. (`exempt` rows keep their `、` by definition.)
6. No bare item ends in `[CJK][0-9]`. Cells carrying template markers are out of
   scope: `宾语1+宾语2` and `主谓句1：…` keep their digits because those are slot
   and numbering markers, not senses. (22 rows are in this class; 68 rows have a
   `sense_index`.)
7. `qualifier` is non-empty only where the source cell contained `：` before the
   list, and never contains `：`.
8. Every parent appears exactly once as a group; no parent is dropped.
9. `examples` is non-empty for every row (inherited from the parent).
10. Total row count equals `593 − Σ(split parents) − Σ(exempt parents) + Σ(items)`,
    and is reported per level.
11. Re-running produces a byte-identical file.

## Workplan

### 1. Splitter and its unit tests

`scripts/grammar-match/split_items.py` plus `test_split_items.py`: qualifier
extraction, `、` splitting, sense-digit stripping, empty-item dropping, the
exemption list, and the id padding.

- **Acceptance**: unit tests cover `需要、该、应该、愿意、得`, `专用名量词：本、个、家`,
  `才4、就5、并1`, a trailing `、`, `有（一）点儿`, `二/两`, and an exempt cell.
- **Commit**: `scripts: split HSK 2025 grammar cells into atomic items`

### 2. Generate the items table

Run the splitter over `extracted/`, write `hsk-2025-grammar-items.csv`, and add
`validate_items.py` implementing the eleven criteria.

- **Acceptance**: all eleven criteria pass; per-level item counts reported;
  byte-identical re-run.
- **Commit**: `scripts: generate and validate the HSK 2025 grammar items table`

### 3. Archive SPEC-116 and document the layout

Mark SPEC-116 superseded, point it at this spec, and update
`data/grammar/README.md` to describe `archive/` versus the live item table.

- **Acceptance**: `npm run check:docs` passes; README describes both.
- **Commit**: `docs: archive SPEC-116 and index SPEC-117`

## Open Questions

1. **Should `examples` be split per item later?** Deferred. Attribution needs
   per-sentence judgement (a sentence may exercise two members at once), so it is
   not a mechanical split. Recommended: leave shared until a matcher needs it.
2. **Should the 14 exemptions be revisited?** `小数、分数、百分数、倍数` and
   `年、月、日、星期` are the two that could arguably be split with the trailing
   `表示法` moved into `qualifier`. Recommended: leave as `exempt` for now and
   revisit only if matching stalls on them.

## Risks

- **A wrong split is harder to spot than a wrong match.** An item like
  `代词或名词性短语作主语` would look plausible in a table. The exemption list and
  the `source_grammar_point` column are the mitigations: every row can be
  compared against what it came from.
- **Item count grows ~3×.** 593 rows become roughly 1,600 items, so downstream
  matching and review cost scales with it. This is the price of per-item
  precision and is the point of the change.
- **The source is third-party data with upstream errors.** id 160's missing
  separator is confirmed on chinesetest.cn, not introduced by us. Other cells may
  carry OCR damage that is not visible as a missing `、`; the `source_grammar_point`
  column is the only way to catch it, which is why it is kept verbatim.
- **Sense digits are a guess about intent.** Stripping `4` from `才4` assumes the
  digit is a sense marker rather than part of the entry. The source is
  consistent in this usage across 25 rows, and `sense_index` makes the
  assumption reversible.
