"""Match 2025 HSK grammar points to the 2010 pattern bank (SPEC-116, item 2).

For each 2025 row, score every plausible 2010 candidate and keep the best.
Writes one `-matched.csv` per level (the 15 output columns plus `match_score`
and `match_status`) into `data/grammar/matched/`.

The scorer is structure-aware on purpose. Plain token equality was measured at
43% coverage on 2026-11-29 while confidently producing wrong matches
(`无论……，都/也……` -> bare `都 N`, `不是……，而是……` -> bare `不是`), so three
guards are load-bearing:

1. **Leading-connective gate** — the first CJK character must match, else 0.
2. **Placeholder-count term** — distinguishes a full pattern from a bare word.
3. **Bare-word penalty** — a 2025 pattern (>=1 slot) may not be matched to a
   2010 row with no slots; that is the shape of every false positive above.

Usage:
    python3.10 scripts/grammar-match/match.py
    python3.10 scripts/grammar-match/match.py --threshold-matched 0.9
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    EXTRACTED_DIR,
    LEVELS,
    MATCHED_DIR,
    PLACEHOLDER as P,
    level_num,
    write_csv,
)
from normalize import cjk_only, row_variants, variants  # noqa: E402

OUTPUT_COLUMNS = [
    "id", "hsk_2025_level", "hsk_2010_level",
    "category_1", "category_2", "category_3",
    "grammar_point", "examples",
    "2010_code", "2010_structure", "2010_structure_english", "2010_wildcard",
    "2010_review", "2010_example", "2010_example_english", "2010_lecture_url",
]

DIAGNOSTIC_COLUMNS = ["match_score", "match_status"]

MATCHED = "matched"
NEEDS_REVIEW = "needs_review"
UNMATCHED = "unmatched"

# Weighting from the spec.
W_SEQ, W_PH, W_LEN = 0.65, 0.20, 0.15

# Every run of Chinese characters in the 2010 pattern must appear in the 2025
# cell. `不仅` is not `不但`, and `但是` is not `可是`: they are synonyms, not the
# same pattern, so attaching one to the other invents a correspondence the
# syllabi do not make.
_CJK_RUNS = re.compile(r"[\u4e00-\u9fff]+")

# A 2025 pattern matched to a slotless 2010 row is the observed false-positive
# shape; damp it below the acceptance threshold rather than trusting the score.
BARE_WORD_PENALTY = 0.55


def load_level(extracted_dir: Path, year: str, level: str) -> list[dict]:
    path = extracted_dir / f"hsk-{year}-grammar-level-{level}.csv"
    if not path.exists():
        raise SystemExit(f"missing input: {path}\nRun extract.py first.")
    with path.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for row in rows:
        row["_level"] = level
    return rows


def load_2025(extracted_dir: Path) -> list[dict]:
    return [r for level in LEVELS for r in load_level(extracted_dir, "2025", level)]


def load_2010(extracted_dir: Path) -> list[dict]:
    rows = [r for level in LEVELS for r in load_level(extracted_dir, "2010", level)]
    for row in rows:
        row["_variants"] = row_variants(row)
    return rows


def variants_for_2025(row: dict) -> list[str]:
    """Whole-cell readings, plus individual tokens for a word-group cell.

    Splitting happens only on `、` (enumeration). Splitting on `，` was tried
    and rejected: it cuts real patterns apart (`不是……，而是……` -> `不是……`),
    which is exactly how bare words won by accident.
    """
    cell = row["grammar_point"]
    if "、" in cell:
        # A `、` cell is an enumeration, not a pattern. Splicing it into one
        # string invents a word the syllabus never listed: `左、右` -> `左右`
        # then matched "# 左右" (approximately) purely by coincidence. Only the
        # individual items are candidates.
        out: list[str] = []
        for token in cell.split("、"):
            if token.strip():
                out.extend(variants(token))
    else:
        out = list(variants(cell))

    seen: set[str] = set()
    ordered: list[str] = []
    for v in out:
        if v and v not in seen:
            seen.add(v)
            ordered.append(v)
    return ordered


def _is_subsequence(needle: str, haystack: str) -> bool:
    it = iter(haystack)
    return all(ch in it for ch in needle)


def words_present(cell: str, pattern: str) -> bool:
    """True when every Chinese word in `pattern` occurs in `cell`, in order.

    The words are the maximal CJK runs, so `虽然*但是` requires both 虽然 and
    但是 — matching 虽然 alone is not enough when the 2010 row also names 但是.
    Each word must appear as a subsequence rather than a contiguous substring:
    the 2010 bank fuses particles (`V1了就 V2`) where 2025 separates them
    (`……了……就……`), and requiring adjacency rejected pairs that are the same
    pattern.
    """
    hay = cjk_only(cell)
    return all(_is_subsequence(run, hay) for run in _CJK_RUNS.findall(pattern))


_CJK_RUNS_ONLY = re.compile(r"[\u4e00-\u9fff]+")

# Markers that make a 2025 cell a *pattern* rather than a lexical item. Evidence
# corroboration is refused for these: `不但……，而且……`'s own examples quote
# 不仅, and using that as evidence would re-introduce exactly the synonym match
# the word rule exists to prevent.
_PATTERN_MARKERS = ("……", "…", "*", "+", "：")


def _anchored(item_text: str, examples: str, pattern_variant: str) -> bool:
    """All pattern words occur in item+examples, and at least one in the item.

    The second half is what keeps this honest: the item itself must carry part of
    the pattern, so the example cannot manufacture a link on its own.
    """
    runs = _CJK_RUNS_ONLY.findall(pattern_variant)
    if not runs:
        return False  # a pattern with no Chinese is matched vacuously elsewhere
    in_item = cjk_only(item_text)
    in_all = cjk_only(item_text + examples)
    # Anchoring works in either direction: 点 is inside 钟点表示法, and 多 is a
    # prefix of 多大. What is refused is an item with no overlap at all, where
    # only the example could supply the connection.
    item_runs = _CJK_RUNS_ONLY.findall(item_text)
    if not item_runs:
        # A pure placeholder form (`AA`, `AABB`) has no Chinese to anchor on, so
        # its examples are the only evidence available: 79.01 AA is illustrated
        # by 高高的个子, which carries the 的 of 3.16.3.
        return all(_is_subsequence(run, in_all) for run in runs)
    anchored = (any(_is_subsequence(run, in_item) for run in runs)
                or any(_is_subsequence(run, pattern_variant.replace("§", "")) for run in item_runs))
    if not anchored:
        return False
    return all(_is_subsequence(run, in_all) for run in runs)


def word_compatible(row25: dict, row10: dict, evidence: bool = False) -> bool:
    """True if some reading of the 2025 cell contains every 2010 word.

    `evidence=True` additionally accepts a word absent from the item but present
    in its **examples** — the member of a correlative pair (`所以` in
    `因为……所以……`), or a descriptive label whose example supplies the rest
    (`钟点表示法` → `# 点 # 分`, where the example is `两点、七点零五…（分）`).

    Evidence is refused when the item is itself a pattern: a pattern's examples
    quote sibling patterns, so corroboration would undo the word rule.

    Evidence is used for **adjudicated** matches only. Automatic matching stays
    strict, so the relaxation cannot quietly widen the accepted set.
    """
    if any(
        words_present(v25, v10)
        for v25 in variants_for_2025(row25)
        for v10 in row10["_variants"]
    ):
        return True
    if not evidence:
        return False
    item_text = row25["grammar_point"]
    if any(marker in item_text for marker in _PATTERN_MARKERS):
        return False
    examples = row25.get("examples") or ""
    if not examples:
        return False
    return any(_anchored(item_text, examples, v10) for v10 in row10["_variants"])


def best_row_for(row25: dict, candidates: list[dict],
                 evidence: bool = False) -> tuple[dict | None, float]:
    """The most similar row of a code that still satisfies the word rule.

    A code spans several rows (`2.14.2` has three). Taking the first row of the
    code attaches an example that describes a different pattern, so the payload
    must come from the row whose words actually line up.
    """
    best, best_score = None, -1.0
    for cand in candidates:
        if not word_compatible(row25, cand, evidence=evidence):
            continue
        score = max((score_pair(v25, v10)
                     for v25 in variants_for_2025(row25)
                     for v10 in cand["_variants"]), default=0.0)
        if score > best_score:
            best, best_score = cand, score
    return best, best_score


def score_pair(a: str, b: str) -> float:
    """Score two normalised skeletons; 0.0 means structurally impossible."""
    ca, cb = cjk_only(a), cjk_only(b)
    if not ca or not cb:
        return 0.0
    if a == b:
        return 1.0
    if ca[0] != cb[0]:  # leading-connective gate
        return 0.0
    if not words_present(a, b):  # every 2010 word must be in the 2025 cell
        return 0.0

    seq = SequenceMatcher(None, ca, cb).ratio()

    pa, pb = a.count(P), b.count(P)
    if pa == pb:
        ph = 1.0
    elif abs(pa - pb) == 1:
        ph = 0.85
    else:
        ph = 0.6

    ln = min(len(ca), len(cb)) / max(len(ca), len(cb))

    score = W_SEQ * seq + W_PH * ph + W_LEN * ln

    if pa > 0 and pb == 0:
        score *= BARE_WORD_PENALTY

    return score


class CandidateIndex:
    """2010 candidates bucketed by first CJK character, matching the gate."""

    def __init__(self, rows: list[dict]) -> None:
        self.by_first: dict[str, list[tuple[dict, str]]] = defaultdict(list)
        for row in rows:
            for v in row["_variants"]:
                c = cjk_only(v)
                if c:
                    self.by_first[c[0]].append((row, v))

    def best(self, variant: str) -> tuple[float, dict | None, str]:
        c = cjk_only(variant)
        if not c:
            return 0.0, None, ""
        best_score, best_row, best_variant = 0.0, None, ""
        for row, v in self.by_first.get(c[0], ()):
            s = score_pair(variant, v)
            if s > best_score:
                best_score, best_row, best_variant = s, row, v
            elif s == best_score and s > 0 and best_row is not None:
                if int(row["id"]) < int(best_row["id"]):
                    best_row, best_variant = row, v
        return best_score, best_row, best_variant


def _rank(score: float, row: dict, level25: int) -> tuple:
    """Higher is better: score first, then same level, then lowest 2010 id."""
    same_level = 1 if level_num(row["_level"]) == level25 else 0
    return (round(score, 6), same_level, -int(row["id"]))


SINGLE_CHAR_CAP = 0.80


def select(row25: dict, index: CandidateIndex,
           cap_single_char: bool = True) -> tuple[float, dict | None]:
    """Best match for one row.

    `cap_single_char` applies the polysemy cap. It belongs to row-level matching,
    where a single character is a fragment of a group cell. At item level the
    character *is* the unit (`太` -> `太 A (了)`), and capping it turns correct
    matches into false negatives, so SPEC-118 disables it.
    """
    level25 = level_num(row25["_level"])
    best_score, best_row = 0.0, None
    for variant in variants_for_2025(row25):
        score, row10, row_variant = index.best(variant)
        if row10 is None:
            continue
        # A single Chinese character is too polysemous to auto-accept against a
        # *structural* 2010 row: `上` matched "上 #" (over #) and `得` matched
        # "得*" (must V) purely because one character lined up. Cap such a win
        # below the acceptance threshold so adjudication decides it. A bare
        # 2010 word still matches exactly (`能` -> `能`), which is correct.
        if cap_single_char and len(cjk_only(variant)) == 1 and P in row_variant:
            score = min(score, SINGLE_CHAR_CAP)
        if best_row is None or _rank(score, row10, level25) > _rank(best_score, best_row, level25):
            best_score, best_row = score, row10
    return best_score, best_row


def status_for(score: float, th_matched: float, th_review: float) -> str:
    if score >= th_matched:
        return MATCHED
    if score >= th_review:
        return NEEDS_REVIEW
    return UNMATCHED


def output_row(row25: dict, score: float, row10: dict | None) -> list:
    base = [
        int(row25["id"]),
        level_num(row25["_level"]),
        level_num(row10["_level"]) if row10 is not None else "",
        row25["category"], row25["subcategory"], row25["detail"],
        row25["grammar_point"], row25["examples"],
    ]
    if row10 is None:
        payload = ["", "", "", "", "", "", "", ""]
    else:
        payload = [row10["code"], row10["structure"], row10["english"],
                   row10["pattern"], row10["review"], row10["example"],
                   row10["example_translation"], row10["url"]]
    return base + payload


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--out-dir", type=Path, default=MATCHED_DIR)
    ap.add_argument("--threshold-matched", type=float, default=0.85)
    ap.add_argument("--threshold-review", type=float, default=0.70)
    args = ap.parse_args()

    rows25 = load_2025(args.extracted_dir)
    rows10 = load_2010(args.extracted_dir)
    print(f"2025 rows: {len(rows25)} | 2010 rows: {len(rows10)}")

    index = CandidateIndex(rows10)

    results: list[tuple[dict, float, dict | None, str]] = []
    for row25 in rows25:
        score, row10 = select(row25, index)
        status = status_for(score, args.threshold_matched, args.threshold_review)
        results.append((row25, score, row10, status))

    args.out_dir.mkdir(parents=True, exist_ok=True)
    header = OUTPUT_COLUMNS + DIAGNOSTIC_COLUMNS
    per_level: dict[str, list[list]] = defaultdict(list)
    for row25, score, row10, status in results:
        per_level[row25["_level"]].append(output_row(row25, score, row10) + [round(score, 4), status])

    for level in LEVELS:
        write_csv(args.out_dir / f"hsk-2025-grammar-level-{level}-matched.csv",
                  header, per_level[level])

    dist = Counter(status for _r, _s, _c, status in results)
    print(f"\nstatus: matched={dist[MATCHED]} needs_review={dist[NEEDS_REVIEW]} "
          f"unmatched={dist[UNMATCHED]} (of {len(results)})")

    print("\nper level (matched / needs_review / unmatched):")
    for level in LEVELS:
        level_statuses = Counter(s for r, _sc, _c, s in results if r["_level"] == level)
        print(f"  HSK{level:<5} {level_statuses[MATCHED]:>3} / "
              f"{level_statuses[NEEDS_REVIEW]:>3} / {level_statuses[UNMATCHED]:>3}")

    buckets = Counter()
    for _r, score, _c, _s in results:
        if score >= 0.95: buckets["0.95-1.00"] += 1
        elif score >= 0.85: buckets["0.85-0.95"] += 1
        elif score >= 0.70: buckets["0.70-0.85"] += 1
        elif score >= 0.50: buckets["0.50-0.70"] += 1
        else: buckets["<0.50"] += 1
    print("\nscore distribution:")
    for k in ["0.95-1.00", "0.85-0.95", "0.70-0.85", "0.50-0.70", "<0.50"]:
        print(f"  {k}: {buckets[k]}")

    print(f"\nwrote {len(LEVELS)} files to {args.out_dir}")


if __name__ == "__main__":
    main()
