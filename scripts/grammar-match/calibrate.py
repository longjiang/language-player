"""Build the calibration gold set and score the matcher against it (SPEC-116, item 2).

Two modes:

    python3.10 scripts/grammar-match/calibrate.py --dump
        Print a deterministic, level-stratified sample with each row's top
        candidates, so a human/LLM can label `gold.csv` without re-deriving
        the shortlist.

    python3.10 scripts/grammar-match/calibrate.py --score
        Compare the matcher's choice against `gold.csv` and report precision,
        recall and where the thresholds should sit.

`gold.csv` columns: id, expected_code, expected_status, note
  - expected_code   the correct 2010 code, or empty when the row genuinely has
                    no counterpart
  - expected_status 'match' or 'none'
"""

from __future__ import annotations

import argparse
import csv
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import LEVELS, MATCHED_DIR, level_num  # noqa: E402
from match import (  # noqa: E402
    MATCHED,
    NEEDS_REVIEW,
    UNMATCHED,
    CandidateIndex,
    load_2010,
    load_2025,
    score_pair,
    select,
    status_for,
    variants_for_2025,
)
from common import EXTRACTED_DIR  # noqa: E402

GOLD = Path(__file__).resolve().parent / "gold.csv"
PER_LEVEL = 6  # 6 x 7 levels = 42 rows


def build_sample(seed: int = 116) -> list[dict]:
    rows25 = load_2025(EXTRACTED_DIR)
    rows10 = load_2010(EXTRACTED_DIR)
    index = CandidateIndex(rows10)

    by_level: dict[str, list[tuple[dict, float, dict | None]]] = defaultdict(list)
    for row in rows25:
        score, row10 = select(row, index)
        by_level[row["_level"]].append((row, score, row10))

    rng = random.Random(seed)
    sample: list[dict] = []
    for level in LEVELS:
        pool = by_level[level]
        # Stratify: aim for a mix of confident and weak rows so the gold set
        # measures both precision (confident) and recall (weak).
        pool = sorted(pool, key=lambda t: t[1])
        weak = pool[: len(pool) // 2]
        strong = pool[len(pool) // 2:]
        take_weak = weak[: PER_LEVEL // 2]
        take_strong = rng.sample(strong, min(PER_LEVEL - len(take_weak), len(strong)))
        for row, score, row10 in take_weak + take_strong:
            sample.append({"row": row, "score": score, "row10": row10, "level": level})
    return sample


def top_candidates(row25: dict, rows10: list[dict], k: int = 4) -> list[tuple[float, dict]]:
    scored = []
    for row10 in rows10:
        best = 0.0
        for v25 in variants_for_2025(row25):
            for v10 in row10["_variants"]:
                s = score_pair(v25, v10)
                if s > best:
                    best = s
        if best > 0:
            scored.append((best, row10))
    scored.sort(key=lambda t: (-t[0], int(t[1]["id"])))
    return scored[:k]


def dump() -> None:
    sample = build_sample()
    rows10 = load_2010(EXTRACTED_DIR)
    print(f"sample: {len(sample)} rows\n")
    for item in sample:
        row = item["row"]
        print(f"### id={row['id']}  level={item['level']}  score={item['score']:.3f} "
              f"-> {item['row10']['code'] if item['row10'] else '-'}")
        print(f"  2025: {row['grammar_point']}")
        print(f"        cat={row['category']}/{row['subcategory']}/{row['detail']}")
        for s, cand in top_candidates(row, rows10):
            print(f"    cand {s:.3f} {cand['code']:<10} {cand['structure'][:34]:<36} | {cand['english'][:38]}")
        print()


def score() -> None:
    if not GOLD.exists():
        raise SystemExit(f"missing {GOLD}; run --dump and label it first.")

    with GOLD.open(newline="", encoding="utf-8") as f:
        gold = {int(r["id"]): r for r in csv.DictReader(f)}
    print(f"gold rows: {len(gold)}")

    rows25 = load_2025(EXTRACTED_DIR)
    index = CandidateIndex(load_2010(EXTRACTED_DIR))
    results = {int(r["id"]): select(r, index) for r in rows25}

    def acceptable(g: dict) -> set[str]:
        return {c.strip() for c in g["acceptable"].split(";") if c.strip()}

    print(f"\n{'th':>5} {'tp':>3} {'fp':>3} {'fn':>3} {'tn':>3} {'prec':>6} {'recall':>7}")
    for th in (0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90):
        tp = fp = fn = tn = 0
        for rid, g in gold.items():
            value, row10 = results[rid]
            ok = acceptable(g)
            predicted = row10["code"] if (row10 is not None and value >= th) else ""
            if predicted and predicted in ok:
                tp += 1
            elif predicted:
                fp += 1
            elif ok:
                fn += 1
            else:
                tn += 1
        precision = tp / (tp + fp) if (tp + fp) else float("nan")
        recall = tp / (tp + fn) if (tp + fn) else float("nan")
        print(f"{th:>5.2f} {tp:>3} {fp:>3} {fn:>3} {tn:>3} {precision:>6.2f} {recall:>7.2f}")

    print("\naccepted rows that disagree with the gold set (>=0.85):")
    bad = 0
    for rid, g in sorted(gold.items()):
        value, row10 = results[rid]
        ok = acceptable(g)
        if row10 is not None and value >= 0.85 and row10["code"] not in ok:
            bad += 1
            print(f"  id={rid} got={row10['code']} ({value:.2f}) expected={g['acceptable'] or '(none)'}")
    print(f"  {bad} disagreements")

    print("\ngold-matched rows the scorer rejected below 0.85 (adjudication targets):")
    n = 0
    for rid, g in sorted(gold.items()):
        value, row10 = results[rid]
        ok = acceptable(g)
        if ok and (row10 is None or row10["code"] not in ok or value < 0.85):
            n += 1
            got = row10["code"] if row10 is not None else "-"
            print(f"  id={rid} expected={g['acceptable']} got={got} ({value:.2f})")
    print(f"  {n} rows")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    group = ap.add_mutually_exclusive_group(required=True)
    group.add_argument("--dump", action="store_true", help="print the sample")
    group.add_argument("--score", action="store_true", help="score against gold.csv")
    args = ap.parse_args()

    if args.dump:
        dump()
    else:
        score()


if __name__ == "__main__":
    main()
