"""Adjudicate below-threshold HSK 2025 items (SPEC-118).

Mirrors SPEC-116's adjudicate.py, keyed by **item id** (`152.01`) instead of a
row id.

    --list [--min-score X] [--limit N]   print the shortlist view
    --apply FILE                         validate and merge decisions
    --check                              coverage of the below-threshold set

`item-adjudications.csv`: id, chosen_2010_code, confidence, rationale.
An empty `chosen_code` records "no counterpart".
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import EXTRACTED_DIR, ITEMS  # noqa: E402
from match import (  # noqa: E402
    MATCHED,
    CandidateIndex,
    load_2010,
    score_pair,
    select,
    status_for,
    variants_for_2025,
    word_compatible,
)
from match_items import ITEM_ADJUDICATIONS  # noqa: E402
from normalize import cjk_only  # noqa: E402

FIELDS = ["id", "chosen_code", "confidence", "rationale"]
THRESHOLD = 0.85


def load_items(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def context():
    items = load_items(ITEMS)
    bank = load_2010(EXTRACTED_DIR)
    index = CandidateIndex(bank)
    by_code: dict[str, list[dict]] = {}
    for row in bank:
        by_code.setdefault(row["code"], []).append(row)
    results = {}
    for it in items:
        adapter = {"id": it["id"], "grammar_point": it["grammar_point"],
                   "_level": it["hsk_2025_level"]}
        score, row10 = select(adapter, index, cap_single_char=False)
        results[it["id"]] = (it, adapter, score, row10,
                             status_for(score, THRESHOLD, 0.70))
    return results, bank, by_code


def top_candidates(adapter: dict, bank: list[dict], k: int = 3) -> list[tuple[float, dict]]:
    scored = []
    for row in bank:
        if not word_compatible(adapter, row):
            continue
        s = max((score_pair(v25, v10)
                 for v25 in variants_for_2025(adapter)
                 for v10 in row["_variants"]), default=0.0)
        if s > 0:
            scored.append((s, row))
    scored.sort(key=lambda t: (-t[0], int(t[1]["id"])))
    out, seen = [], set()
    for s, row in scored:
        if row["code"] in seen:
            continue
        seen.add(row["code"])
        out.append((s, row))
        if len(out) >= k:
            break
    return out


def do_list(min_score: float, limit: int) -> None:
    results, bank, _ = context()
    pending = [(rid, v) for rid, v in results.items()
               if v[4] != MATCHED and v[2] >= min_score]
    pending.sort(key=lambda kv: -kv[1][2])
    if limit:
        pending = pending[:limit]
    print(f"# {len(pending)} items to adjudicate (score >= {min_score})")
    print("# id|grammar_point|category|score|auto_code|candidates")
    for rid, (it, adapter, score, auto, _status) in pending:
        cat = "/".join(x for x in (it["category_2"], it["category_3"]) if x) or it["category_1"]
        cands = " ".join(f"{c['code']}@{s:.2f}" for s, c in top_candidates(adapter, bank))
        print(f"{rid}|{it['grammar_point']}|{cat}|{score:.2f}|{auto['code'] if auto else '-'}|{cands or '-'}")


def do_apply(path: Path, update: bool) -> None:
    results, _bank, by_code = context()
    with path.open(newline="", encoding="utf-8") as f:
        incoming = list(csv.DictReader(f))

    problems, clean = [], []
    for d in incoming:
        rid = d["id"].strip()
        if rid not in results:
            problems.append(f"unknown item id {rid}")
            continue
        chosen = (d.get("chosen_code") or "").strip()
        if chosen.lower() == "none":
            chosen = ""
        if chosen:
            if chosen not in by_code:
                problems.append(f"{rid}: unknown code {chosen!r}")
            else:
                adapter = results[rid][1]
                relaxed = dict(adapter, examples=results[rid][0].get("examples", ""))
                if not any(word_compatible(relaxed, c, evidence=True) for c in by_code[chosen]):
                    problems.append(f"{rid}: {chosen} violates the word rule")
        conf = (d.get("confidence") or "").strip().lower()
        if conf not in {"high", "medium", "low"}:
            problems.append(f"{rid}: confidence must be high/medium/low")
        clean.append({"id": rid, "chosen_code": chosen, "confidence": conf,
                      "rationale": (d.get("rationale") or "").strip()})

    if problems:
        print("REFUSED:", file=sys.stderr)
        for p in problems[:20]:
            print("  " + p, file=sys.stderr)
        raise SystemExit(1)

    existing: list[dict] = []
    if ITEM_ADJUDICATIONS.exists():
        with ITEM_ADJUDICATIONS.open(newline="", encoding="utf-8") as f:
            existing = list(csv.DictReader(f))
        taken = {c["id"] for c in clean}
        if update:
            existing = [r for r in existing if r["id"] not in taken]
        else:
            have = {r["id"] for r in existing}
            clean = [c for c in clean if c["id"] not in have]

    merged = existing + clean
    merged.sort(key=lambda r: (float(r["id"].split(".")[0]),
                               int(r["id"].split(".")[1]) if "." in r["id"] else 0))
    with ITEM_ADJUDICATIONS.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(merged)

    below = {rid for rid, v in results.items() if v[4] != MATCHED}
    covered = {r["id"] for r in merged}
    print(f"applied {len(clean)}; {len(merged)} total; "
          f"still pending: {len(below - covered)}")


def do_check() -> None:
    results, _bank, _ = context()
    below = {rid for rid, v in results.items() if v[4] != MATCHED}
    if not ITEM_ADJUDICATIONS.exists():
        raise SystemExit("no item-adjudications.csv")
    with ITEM_ADJUDICATIONS.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    have = {r["id"] for r in rows}
    missing, extra = below - have, have - below
    print(f"below threshold: {len(below)} | decided: {len(have)}")
    print(f"missing: {len(missing)} | extra: {len(extra)}")
    if missing:
        print("  first missing:", sorted(missing)[:8])
    if extra:
        print("  first extra:", sorted(extra)[:8])
    if missing or extra:
        raise SystemExit(1)
    print("OK: coverage complete")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--list", action="store_true")
    g.add_argument("--apply", type=Path)
    g.add_argument("--check", action="store_true")
    ap.add_argument("--min-score", type=float, default=0.0)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--update", action="store_true")
    args = ap.parse_args()

    if args.list:
        do_list(args.min_score, args.limit)
    elif args.apply:
        do_apply(args.apply, args.update)
    else:
        do_check()


if __name__ == "__main__":
    main()
