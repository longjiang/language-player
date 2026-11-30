"""Match HSK 2025 grammar items to the 2010 bank (SPEC-118).

Consumes the atomic items table from SPEC-117 and attaches at most one 2010 row
per item, reusing SPEC-116's scorer and gates:

    data/grammar/hsk-2025-grammar-items.csv           1,135 items
  + data/grammar/extracted/hsk-2010-grammar-level-*.csv   1,016 bank rows
  -> data/grammar/hsk-2025-grammar-items-matched.csv   items + payload + provenance

`item-adjudications.csv` (committed) is replayed for every item the scorer places
below the acceptance threshold, so the run stays deterministic.

Usage:
    python3.10 scripts/grammar-match/match_items.py
    python3.10 scripts/grammar-match/match_items.py --threshold-matched 0.90
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import DATA_DIR, EXTRACTED_DIR, ITEMS, level_num, write_csv  # noqa: E402
from match import (  # noqa: E402
    MATCHED,
    CandidateIndex,
    best_row_for,
    load_2010,
    select,
    status_for,
)

ITEM_MATCHED = DATA_DIR / "hsk-2025-grammar-items-matched.csv"
ITEM_ADJUDICATIONS = DATA_DIR / "item-adjudications.csv"

# Reviewer-supplied matches. They take precedence over everything and are allowed
# to name a row that the word rule would reject: a manual decision is a judgement
# about meaning, which no string rule can reproduce.
MANUAL_MATCHES = DATA_DIR / "manual-matches.csv"

ITEM_COLUMNS = [
    "id", "parent_id", "item_index", "item_count", "split_policy",
    "grammar_point", "title", "source_grammar_point", "qualifier", "sense_index",
    "hsk_2025_level", "category_1", "category_2", "category_3", "examples",
]

PAYLOAD_COLUMNS = [
    "2010_code", "2010_structure", "2010_structure_english", "2010_wildcard",
    "2010_review", "2010_example", "2010_example_english", "2010_lecture_url",
]

PROVENANCE_COLUMNS = [
    "scorer_score", "scorer_status", "match_source", "confidence", "rationale",
]


def load_items(path: Path) -> list[dict]:
    if not path.exists():
        raise SystemExit(f"missing {path}; run split_items.py first")
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def canonical_title(item: dict) -> str:
    """`{first of qualifier/category_3/category_2/category_1} {grammar_point}`.

    The label gives the reader the class of point before the point itself
    (`能愿动词 需要`, `专用名量词 把`); when every label is empty the title is just
    the point.
    """
    point = item["grammar_point"].strip()
    for key in ("qualifier", "category_3", "category_2", "category_1"):
        label = (item.get(key) or "").strip()
        # A label identical to the point adds nothing: seven rows have a blank
        # 语法内容 whose fallback text is the same as their 细目.
        if label and label != point:
            return f"{label} {point}".strip()
    return point


def as_row(item: dict) -> dict:
    """Adapter: the scorer expects `grammar_point` and `_level`."""
    return {
        "id": item["id"],
        "grammar_point": item["grammar_point"],
        "_level": item["hsk_2025_level"],
    }


def load_manual(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    with path.open(newline="", encoding="utf-8") as f:
        return {r["id"]: r["chosen_code"].strip() for r in csv.DictReader(f)}


def load_decisions(path: Path) -> dict[str, dict]:
    if not path.exists():
        return {}
    with path.open(newline="", encoding="utf-8") as f:
        return {d["id"]: d for d in csv.DictReader(f)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--items", type=Path, default=ITEMS)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--out", type=Path, default=ITEM_MATCHED)
    ap.add_argument("--adjudications", type=Path, default=ITEM_ADJUDICATIONS)
    ap.add_argument("--threshold-matched", type=float, default=0.85)
    ap.add_argument("--threshold-review", type=float, default=0.70)
    args = ap.parse_args()

    items = load_items(args.items)
    bank = load_2010(args.extracted_dir)
    index = CandidateIndex(bank)
    decisions = load_decisions(args.adjudications)
    manual = load_manual(MANUAL_MATCHES)

    by_code: dict[str, list[dict]] = defaultdict(list)
    for row in bank:
        by_code[row["code"]].append(row)

    rows: list[list] = []
    statuses: Counter = Counter()
    sources: Counter = Counter()
    problems: list[str] = []

    for item in items:
        adapter = as_row(item)
        # `best_row_for` also needs the examples for evidence-corroborated pairs.
        row_for_code = dict(adapter, examples=item.get("examples", ""))
        # Items are atomic: no single-character cap (see match.select).
        score, row10 = select(adapter, index, cap_single_char=False)
        status = status_for(score, args.threshold_matched, args.threshold_review)

        # A decision always wins, including over an automatic match: that is how
        # a single-character item whose auto-match is the wrong sense (`上` ->
        # `(在) N 上`) is corrected without lowering the threshold for everyone.
        if item["id"] in manual:
            code = manual[item["id"]]
            if code not in by_code:
                problems.append(f"{item['id']}: manual match names unknown code {code!r}")
                row10 = None
            else:
                # Prefer the word-compatible row when there is one; otherwise take
                # the first row of the code, since the reviewer chose it by sense.
                row10, best = best_row_for(row_for_code, by_code[code], evidence=True)
                if row10 is None:
                    row10 = by_code[code][0]
                # Keep the scorer's score: it is the diagnostic for how close the
                # row was, and overwriting it with 0 would contradict a
                # scorer_status of `matched`.
                score = max(score, best)
            source, confidence = "manual", "high"
            rationale = "manual match by reviewer"
            decision = None
        else:
            decision = decisions.get(item["id"])
        if item["id"] in manual:
            pass
        elif decision is not None:
            source = "adjudicated"
            confidence = decision.get("confidence", "")
            rationale = decision.get("rationale", "")
            chosen = (decision.get("chosen_code") or "").strip()
            if chosen:
                if chosen not in by_code:
                    problems.append(f"{item['id']}: unknown code {chosen!r}")
                    row10 = None
                else:
                    row10, best = best_row_for(row_for_code, by_code[chosen], evidence=True)
                    if row10 is None:
                        problems.append(
                            f"{item['id']}: {chosen} has no row with the item's words "
                            f"({item['grammar_point']!r})")
                    else:
                        # Keep the scorer's score: an evidence match has no
                        # comparable score of its own, and zeroing it would
                        # contradict a scorer_status of `matched`.
                        score = max(score, best)
            else:
                row10 = None
        elif status == MATCHED:
            source, confidence, rationale = "auto", "", ""
        else:
            source, confidence, rationale = "unmatched", "", ""
            row10, score = None, score

        statuses[status] += 1
        sources[source] += 1

        if row10 is None:
            payload = [""] * len(PAYLOAD_COLUMNS)
        else:
            payload = [
                row10["code"], row10["structure"], row10["english"],
                row10["pattern"], row10["review"], row10["example"],
                row10["example_translation"], row10["url"],
            ]

        rows.append([
            item["id"], item["parent_id"], item["item_index"], item["item_count"],
            item["split_policy"], item["grammar_point"], canonical_title(item),
            item["source_grammar_point"], item["qualifier"], item["sense_index"],
            item["hsk_2025_level"], item["category_1"], item["category_2"],
            item["category_3"], item["examples"],
        ] + payload + [
            round(score, 4), status, source, confidence, rationale,
        ])

    if problems:
        print(f"\nERROR: {len(problems)} adjudications are unusable:", file=sys.stderr)
        for p in problems[:20]:
            print("  " + p, file=sys.stderr)
        raise SystemExit(1)

    header = ITEM_COLUMNS + PAYLOAD_COLUMNS + PROVENANCE_COLUMNS
    write_csv(args.out, header, rows)

    codes = Counter(r[len(ITEM_COLUMNS)] for r in rows if r[len(ITEM_COLUMNS)])
    # Address the provenance columns by name: the row is columns + payload +
    # provenance, so counting on a negative offset silently read `scorer_status`
    # where it meant `match_source` and always reported 0.
    src = len(ITEM_COLUMNS) + len(PAYLOAD_COLUMNS) + PROVENANCE_COLUMNS.index("match_source")
    code = len(ITEM_COLUMNS)
    print(f"items: {len(items)} -> columns: {len(header)}")
    print(f"  matched auto:        {statuses[MATCHED]}")
    print(f"  adjudicated:         {sources['adjudicated']}"
          f" ({sum(1 for r in rows if r[src] == 'adjudicated' and r[code])} with a code)")
    print(f"  unmatched:           {sources['unmatched'] + sum(1 for r in rows if r[src] == 'adjudicated' and not r[code])}")
    print(f"  reused 2010 codes:   {sum(1 for n in codes.values() if n > 1)}")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
