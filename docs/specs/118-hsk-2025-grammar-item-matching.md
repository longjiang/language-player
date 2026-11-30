# SPEC-118: HSK 2025 Grammar Item Matching — Items ↔ 2010 Bank

## Metadata

- **Spec ID**: SPEC-118
- **Feature**: Match each atomic HSK 2025 grammar item (from SPEC-117) to at most
  one HSK 2010 bank row, producing `hsk-2025-grammar-items-matched.csv`
- **Status**: draft
- **Created**: 2026-11-29
- **ROADMAP Phase**: Phase 5: Content Features
- **Depends on**: [SPEC-117](117-hsk-2025-grammar-items.md) — the items table
- **See also**: [SPEC-116](116-hsk-grammar-point-matching.md) — the superseded
  row-level attempt; it contributes the gates and the calibration method, and
  explains why row-level matching stalls

## Why try again

SPEC-116 matched whole 2025 rows and reached 304 of 593, with a tail that mixed
three different problems:

1. rows that were really **several** grammar points (`需要、该、应该、愿意、得`),
2. rows that **describe** a pattern rather than quote it
   (`处所+有+数量短语+名词`),
3. rows with **no** 2010 counterpart (affixes, measure-word lists).

SPEC-117 removed problem 1 by splitting. This spec matches the resulting
1,144 items, which changes the shape of the task:

| | SPEC-116 (rows) | SPEC-118 (items) |
|---|---|---|
| Candidates | 593 | 1,144 |
| Unit | a row, possibly 36 points | one point |
| Group ambiguity | choose one member arbitrarily | each member matches itself |
| Automatic at 0.85 | 195 (33%) | 396 (35%) |
| `152 需要、该、应该、愿意、得` | one arbitrary member | `该`→`6.11.3`, `得`→`4.15.3`, each its own row |

The single-row match was the defect: a group row could only ever attach *one*
2010 entry, so the deliverable presented a gloss for one member as if it
described all of them.

## Goals

- Produce `hsk-2025-grammar-items-matched.csv`: one row per item, carrying its
  2010 payload when a match passes the gates.
- Keep the gates that SPEC-116 measured as necessary. The item level wants its
  own threshold, derived from an **item-level** gold set (the row-level values do
  not transfer: items are single words, so the placeholder and bare-word terms
  behave differently). That calibration was **deferred**; see criterion 10.
- Make every decision auditable inline, as in SPEC-116.

## Non-goals

- No changes to the items table. This spec consumes it.
- No per-item attribution of `examples` here — sentences are attributed in
  [SPEC-117](117-hsk-2025-grammar-items.md) (criteria 12–16) and this spec
  consumes the result.
- No UI. This is data.

## Inputs

| Path | Rows |
|---|---|
| `data/grammar/hsk-2025-grammar-items.csv` | 1,144 |
| `data/grammar/extracted/hsk-2010-grammar-level-{1..6,7-9}.csv` | 1,016 |

## Output

`data/grammar/hsk-2025-grammar-items-matched.csv`

14 of the items table's 15 columns (all except `parent_examples`, which is an
audit column for the splitter), then a derived `title`, then the 8 `2010_*`
payload columns and the 5 provenance columns — **28 in total**.

| Field | Meaning |
|---|---|
| `title` | Display title: `{first available of qualifier/category_3/category_2/category_1} {grammar_point}` — e.g. `能愿动词 需要`, `专用名量词 把`. A label identical to the point is skipped, so the seven rows whose 语法内容 was blank do not read `陈述句 陈述句`. Derived, not sourced. |
| `2010_code` | The matched bank code, empty when unmatched. |
| `2010_structure` | Human-readable pattern. |
| `2010_structure_english` | Gloss. |
| `2010_wildcard` | Wildcard form. |
| `2010_review` | Bank cross-references, verbatim (as SPEC-116 §`2010_review`). |
| `2010_example` | Example sentence. |
| `2010_example_english` | Example translation. |
| `2010_lecture_url` | Chinese Zero to Hero lecture. |
| `scorer_score` | Best candidate score, 4 dp. |
| `scorer_status` | `matched` / `needs_review` / `unmatched` — the scorer's verdict, before adjudication. |
| `match_source` | `auto`, `adjudicated` or `manual`. |
| `confidence` | From the adjudication; empty for `auto`. |
| `rationale` | One line; empty for `auto`. |

A `2010_code` spans several rows, so the payload is taken from **the most
similar row of that code that satisfies the word rule** — not the first row of
the code (SPEC-116 § Implementation result records that bug).

## Matching rules

The scorer is reused from SPEC-116; the rules that carry over are:

1. **Leading-connective gate** — first CJK character must match, else 0.
2. **Word rule (hard)** — every Chinese word of the 2010 pattern must occur in
   the item, in order, as a subsequence. `不仅` ≠ `不但`.
3. **Correlative pairs: evidence-corroborated matching (adjudicated only).**
   An item that is one half of a fixed pair cannot reach the pair's row under
   the strict rule. `所以` is the second half of `因为……所以……` (2.06.3), so the
   leading-character gate drops the row (`因` ≠ `所`) and the word rule then
   objects to the missing `因为`. No standalone `所以` row exists.

   For **adjudicated** matches only, a word missing from the item is also
   accepted when it occurs in the item's **examples** — the pair is literally
   the sentence that teaches the item.

   Two limits keep this from becoming a loophole:

   - the item itself must anchor the pattern (at least one of its words, in
     either direction of containment), so examples cannot manufacture a link;
   - a **pattern-shaped item** (`不但……，而且……`) is refused outright, because a
     pattern's own examples quote its synonyms and would otherwise re-admit the
     match the word rule exists to prevent.

   A **synonym-list row** defeats the rule the other way: `7-9.082
   无非／不过／只不过／只是…… 而已／罢了` names six alternatives, so a single
   member (`只是`) can never corroborate all of them. Those stay unmatched. Automatic matching stays strict, so this
   cannot quietly widen the accepted set. It is deliberately narrow: `为了……`
   still does not reach 4.17.4 (which requires `而`, absent from both the item
   and its examples), and `不但…而且…` still does not reach 4.01.1.

4. **Placeholder-form items carry no Chinese anchor.** `AA`, `AABB`, `ABAB`
   normalise to placeholders only, so `cjk_only()` is empty and `score_pair`
   returns 0 — they can never match automatically. They are attached by explicit
   decision instead: verb reduplication to `4.07.3` (`V + V + O`), adjective
   reduplication to `3.16.3` (`A + A + 的`).

   > **Hazard, documented rather than fixed.** A 2010 pattern with no Chinese at
   > all (`V + V + O`) makes `words_present` vacuously true, so it would accept
   > *any* item. Automatic matching cannot reach it (no anchor means score 0), so
   > only a reviewed decision can use it — but the vacuity is a property of the
   > rule, not a safety feature.

5. **No single-character cap at item level.** The cap from SPEC-116 is
   **disabled** here. At row level a single character was a fragment of a group
   cell, so capping it was right; at item level the character *is* the unit, and
   `太` → `太 A (了)` scored 0.97 but was being forced to 0.80 and left
   unreviewed. Capping produced 78 false negatives. The genuinely ambiguous
   single characters (`上`, `下`, `前`, `后`, `了`, `不`, `把`, `为`, `可`, `支`,
   `所`) are corrected instead by **explicit override decisions**, which take
   precedence over an automatic match.
6. **Bare-word penalty** — a 2025 item with slots may not attach to a slotless
   2010 row (×0.55).

One rule **does not** carry over unchanged:

> **The bare-word penalty almost never fires here.** At row level, a 2025
> *pattern* attaching to a bare 2010 word was the dominant false-positive shape.
> An item is usually a bare word, and attaching it to a 2010 *pattern*
> (`敢` → `敢 V`) is the normal, wanted case. The penalty therefore triggers on
> the opposite, rare direction only, and the score distribution is different.
> The threshold is nevertheless still the row-level 0.85, because the
> item-level re-calibration was deferred (criterion 10). That is an accepted
> weakness rather than a measured choice.

### Candidate generation

An item is already atomic, so only `variants()` applies — no `、` splitting
(there is none left) and no qualifier handling. `X/Y` and parenthetical
expansion still apply (`二/两`, `沿（着）`).

## Adjudication

Same mechanism as SPEC-116, keyed by **item id** (`152.01`) rather than a row id:

- `data/grammar/item-adjudications.csv` columns:
  `id, chosen_2010_code, confidence, rationale`.
- Committed as an input; replayed deterministically.
- A decision **overrides an automatic match** when one exists. This is how a
  wrong-sense single-character match is corrected without lowering the threshold
  for everyone else (`3.01 上` scored 0.97 against `(在) N 上`, and is overridden
  to `none`).
- `--update` revises an existing decision, `--prune` drops decisions for items
  the scorer now matches itself (the two sets are kept disjoint).

The adjudicator sees the top candidate shortlist, as before.

### The pass, as actually run

Progressed in three stages, all recorded in the same decisions file:

1. **Forced `none`** (498 items) — score 0, meaning no candidate cleared the
   gates. Nothing to choose between, so the decision is mechanical, recorded with
   that rationale.
2. **Single-character overrides** (25) — after the cap was removed, the scorer's
   picks for ambiguous characters were corrected: 3 remapped (`了` → `V O 了`,
   `得` → `V 得 A`, `也` → `5.A14`), 22 set to `none` (`上/下/前/后` are locative
   nouns, not `TIME 前/后`; `把` as a measure word is not the 把 construction).
3. **Individual review of the remaining 244** — item by item. 50 accepted, 194
   set to `none` because the candidate was a character coincidence rather than
   the same word (`那儿` is not `那`; `未必` is not `非`; `根据` is not the
   measure word `根`).

Final: **526 matched** (355 automatic + 113 decided + 58 manual), **618
unmatched**. Every one of the 1,144 items carries a decision or a manual match.
A manual match is itself the decision: the 52 `none` adjudications that used to
sit under the older manual rows contradicted them and were dropped, so a manual
row now has no adjudication at all.

## Reverse sweep (2010 → 2025)

Matching runs forward (each item seeks a row), which structurally cannot see a
row whose leading word differs from the item's. A reverse pass asks the opposite
question — *which unmatched item could this unused 2010 row belong to?* — and it
found three holes that the forward pass had closed as `none`:

| 2010 row | item | why forward missed it |
|---|---|---|
| `5.A10 何至于` | 537 何至于…… | scored 0.53, below threshold, then judged `none` |
| `6.26.1 别说` | 573 别说……，都/也…… | same |
| `3.15.2 什么` "any" | 380 动词+什么（就是）是什么 | the item leads with 动词, not 什么 |

A second reverse pass keyed on **exact shared words** (a run of the 2010 row
identical to an unmatched item's word, both at least two characters) produced 34
pairs across 6 items; 9 are genuine:

| item | 2010 row |
|---|---|
| 214 用反问句表示强调：不是……吗？ | `2.13.2 N 不是……吗？` |
| 126 用"还是"连接的选择问句 | `3.03.1 N1 还是 N2` |
| 211 形容词/动词+极了/坏了 | `3.15.3 A 极了` |
| 207 趋向补语：开始（上/起来） | `4.20.4 V 起来 'to start to V'` |
| 208 趋向补语：持续（下去/下来） | `5.27.1 V 下来` |
| 243 概数：用"大概"表示 | `4.13.1 大概 #` |
| 568 假若/假使 | `7-9.109 倘若／假设／假使／若` |
| 121 / 384 composite complement descriptions | first-listed row, `medium` |

**Most of a naive reverse sweep is noise.** A single-word row like `是` "fits"
every item containing 是, so a plain compatibility test yields 199 pairs of which
almost none are real. The discriminating filter is *size*: restrict to unused
rows that are a single plain word (150 of them) and to unmatched items that name
that exact word (or contain it as a run). That reduced 199 candidates to 3, all
genuine.

> **`word_compatible` is necessary, not sufficient.** After all passes, 666 of
> the 667 unmatched items still satisfy the word rule against *some* row — a
> decision overrode each one because the row is the wrong *sense* (`后—` is
> compatible with `TIME 后`, `一` with `一 + M + M`). Compatibility can never be
> used as a precision metric on its own; only reading the gloss settles it.

Bank coverage after both directions: **361 of 1,016** 2010 rows used (341 of 607
codes). The remainder are patterns the 2025 syllabus does not list — the 2010
bank is broader than the current exam.

## Eyeball pass over the matches

Every matched pair was reviewed by reading the 2025 item against the 2010 row's
structure and gloss, rather than trusting the score. Twelve were wrong:

| item | was | why it is wrong |
|---|---|---|
| 242 `……了……（就）……` | `1.14.1 V O 了` | 了…就 is `3.02.1`; the V O 了 example is 他去学校了 |
| 460.01 `后—` | `1.14.2 TIME 后` | a class prefix is not a time noun |
| 410.02 `多—` | `2.01.3 # 几/多` | prefix vs approximate-number pattern |
| 183/408/486 `不A不B` | `2.02.1 V不V` | reduplicative/double-negative vs the A-not-A question |
| 332 `……，好……` | `3.01.1 V 好` | purpose marker vs the result complement |
| 528 `X了Y，Y了X` | `3.07.1 V+了+DURATION` | reciprocal format vs duration complement |
| 461.06 `—为` | `5.05.3 V 为 wéi N` | class suffix vs the preposition |
| 11.01 `一` | `6.14.1 一 + M + M` | numeral vs distributive reduplication |
| 473.06 `时时` | `7-9.066 时A时B` | "constantly" vs the alternating format |
| 178.04 `而且` | `7-9.128 三重以上的复句` | a conjunction vs a complex-sentence heading |

They share one shape: **a single-character or affix item matched a row that
merely contains that character**, because the score was high and nothing else
competed. The word rule does not catch it — `后` really is in `TIME 后`.

> **A code can carry the wrong sibling.** `best_row_for` returns the
> highest-scoring row of the chosen code, which need not be the right sense:
> `279 够……的` lands on `4.14.1 V 够 (#)` (睡够八小时) instead of the sibling
> `够 A` (够大的), and `427 所` lands on the measure-word `所` (一所大学) instead
> of `S + (所) + V + 的`. The code is right, the attached example is not. Fixing
> it needs sense-level disambiguation, which this spec does not attempt.

### What splitting 120 revealed

Turning `动词+上/下/进/出/过/回` into six items made three of them match
automatically — all wrong: `上` → `(在) N 上` "with regard to", `下` →
`(在) SITUATION 下`, `过` → `V 过` (experiential aspect). The bare directional
complements have no row of their own; the bank only offers compounds (`V 下来`,
`V 出来`) and different senses. All six are therefore `none`.

That is the value of splitting even when nothing matches: the single row had been
silently inert, while its six parts each expose — and now record — why no
counterpart exists.

## Manual matches

A reviewer-supplied match list — `data/grammar/manual-matches.csv`
(`id, chosen_code, note`) — takes precedence over both the scorer and the
adjudications, and is recorded with `match_source = manual`.

**Manual matches are exempt from the word rule by design.** The rule is a string
heuristic; a reviewer choosing a row by meaning may legitimately pick one whose
wording differs (`虽然……，可是……` → `2.14.2 虽然……但是`, `三` → `1.05.2 一～九十九`,
`用动态助词“过”表示` → `2.14.1 V 过`, `疑问代词+疑问代词` →
`3.08.2 S + Q1 + 就 + Q2`). Applying the rule to them would reject exactly the
cases the manual pass exists to settle. The validator therefore counts them and
skips the check, so the exemption is visible rather than silent.

**A manual match is its own decision**, so it needs no adjudication row. The 58
manual rows carry none, and criterion 7 excludes them from the set that must be
adjudicated. The older 52 manual rows did carry a `none` adjudication from before
the manual list existed; those contradicted the match they sat under and were
removed.

Two consequences worth knowing:

- a manual pair that names a code whose rows are *all* word-incompatible still
  resolves, using the code's first row as the payload. The code is the reviewer's
  decision; the attached example may not be the ideal sibling.
- `scorer_score` keeps the scorer's value rather than being zeroed. An earlier
  version overwrote it with 0 for evidence-based matches, which contradicted
  `scorer_status = matched` and failed validation — a diagnostic column must
  describe what the scorer saw, not what the decision used.

## Validation and acceptance criteria

1. Row count equals the items table (1,144); the copied item columns are
   byte-identical to their source rows.
2. `id` is unique and matches the items table exactly, in the same order.
3. Every non-empty `2010_code` exists in the bank, and its payload matches one of
   that code's rows.
4. Every matched item satisfies the word rule against **some** row of its code.
5. `scorer_status` ∈ {matched, needs_review, unmatched}; `matched` implies
   `scorer_score ≥ threshold`. The pairing may still be an override
   (`match_source` = `adjudicated` or `manual`): the score describes what the
   scorer saw, not how the row was finally decided.
6. `match_source=adjudicated` implies a decision exists whose
   `chosen_2010_code` equals `2010_code`, and a non-empty `confidence`;
   `auto` implies neither.
7. Every below-threshold item has exactly one decision, except an item resolved
   by a reviewer-supplied manual match, which is its own decision. Decisions above
   the threshold are allowed and are treated as overrides; they must still satisfy
   the word rule.
8. Every row either has a `2010_code` or is listed as unmatched.
9. `2010_review` is byte-identical to the matched row's `review` cell, and every
   full code it references exists in the bank.
10. Gold set: ≥40 hand-labelled items, 6 per level, with precision and recall
    recorded per threshold, and the threshold chosen from that table rather than
    inherited. **Deferred — not met.** No `gold_items.csv` exists, so 0.85 is
    still the row-level value. The row-level calibration (42 labelled rows:
    precision 0.93, recall 0.78 at 0.85) is the interim evidence, and it does not
    transfer. The gap is tolerable for now only because 731 items were
    hand-decided, which leaves the 355 auto matches as the sole unreviewed
    output — the population a future gold set should sample.
11. Re-running produces a byte-identical file.
12. `title` matches the derivation above for every row.

## Workplan

### 1. Item scorer and per-item output

`scripts/grammar-match/match_items.py`, reusing `match.py`'s scorer and gates.

- **Acceptance**: writes the merged table with the payload and provenance
  columns; no behaviour change to the shared scorer.
- **Commit**: `scripts: match HSK 2025 grammar items against the 2010 bank`

### 2. Gold set and threshold calibration — deferred

`scripts/grammar-match/gold_items.csv` (≥40 items, 6 per level, stratified),
plus a calibration mode that prints precision/recall per threshold.

**Not done.** The threshold is inherited from SPEC-116's row-level calibration;
criterion 10 records the gap and what would close it. `calibrate.py` still scores
the row-level `gold.csv` (42 rows) and is unchanged.

### 3. Adjudication and validation

Bulk `none` for affix/measure-word items, individual review for the rest, then
`validate_items_match.py` implementing the data criteria above (criterion 10 is
process-level and deferred).

- **Acceptance**: every implemented criterion passes, including byte-identical
  re-run.
- **Commit**: `data: add item-level matches and adjudications`

## Upstream data defects encountered

Two defects belong to the publisher's data, not to this pipeline. Both are
reported rather than repaired:

- **Dangling `review` reference.** Bank row 365 (`究竟 Q`, code `4.20.3`) points
  at `2.16.3` in its `review` cell, but the 2010 file has **no 2.16 section at
  all**. `2010_review` is carried verbatim, so the dangling reference survives
  into the output and the validator counts it instead of failing.
- **Missing separator** in 2025 id 160 (`句公斤`), confirmed on
  <https://www.chinesetest.cn/syllabus> and handled by `corrections.csv` (see
  [SPEC-117](117-hsk-2025-grammar-items.md)).

## Open Questions

1. **Reuse across items is now expected.** One 2010 row legitimately backs several
   items (`场`, `顿`, `趟` may all point at `# 趟`). This is the uniqueness policy
   from SPEC-116 carried over: allow it, and report the reuse counts.
2. **Should items with `split_policy=exempt` be matched at all?** They are
   descriptions, and the leading-character gate usually rejects them. Recommended:
   let the scorer decide and adjudicate them like any other item — no special case.

## Risks

- **~65% of items will be unmatched.** That is a property of the data: the 2010
  bank is a pattern bank and many items are nouns, measure words or affixes it
  never listed. The unmatched count is not a quality metric.
- **Item-level matching multiplies the review surface** (~742 rows versus ~289
  unmatched rows before). The bulk-`none` rule exists to keep human attention on
  the function words where judgement actually matters.
- **A wrong match now looks more precise.** Attaching `需要` to `需` is a
  plausible-looking row that is not the same word; the word rule permits it
  because `需` is a subsequence of `需要`. Adjudication must watch for
  bound-morpheme versus free-word pairs.
