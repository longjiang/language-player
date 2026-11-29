"""LLM adjudication of the below-threshold tail (SPEC-116, item 3).

The automatic scorer is deliberately conservative (precision 0.94, recall 0.68
at the 0.85 threshold), so ~360 rows land below the bar. Those are decided in
context, against the scorer's own shortlist, and written to
`data/grammar/adjudications.csv`, which is committed and replayed
deterministically on every run.

Modes:

    --list [--level 4] [--limit 40]
        Print the compact adjudication view: the 2025 row plus its top
        candidates. One line per candidate, so a decision can be made without
        re-deriving the shortlist.

    --apply FILE [--replace]
        Validate and merge decisions (id,chosen_code,confidence,rationale) into
        adjudications.csv. Refuses unknown ids, unknown codes, duplicate ids,
        and rows that were not below threshold.

    --check
        Assert every below-threshold row has exactly one decision.

`chosen_code` may be empty or `none` to record "no counterpart".
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import ADJUDICATIONS, EXTRACTED_DIR, LEVELS, level_num  # noqa: E402
from match import (  # noqa: E402
    MATCHED,
    NEEDS_REVIEW,
    UNMATCHED,
    CandidateIndex,
    load_2010,
    load_2025,
    select,
    status_for,
    variants_for_2025,
)
from normalize import cjk_only  # noqa: E402

DEFAULT_THRESHOLD = 0.85


def _context(threshold: float):
    rows25 = load_2025(EXTRACTED_DIR)
    rows10 = load_2010(EXTRACTED_DIR)
    index = CandidateIndex(rows10)
    by_code = {}
    for row in rows10:
        by_code.setdefault(row["code"], row)
    results = {}
    for row in rows25:
        score, row10 = select(row, index)
        results[int(row["id"])] = (row, score, row10,
                                   status_for(score, threshold, 0.70))
    return results, rows10, by_code


def top_candidates(row25: dict, rows10: list[dict], k: int = 4) -> list[tuple[float, dict]]:
    from match import score_pair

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
    out, seen = [], set()
    for s, row10 in scored:
        if row10["code"] in seen:
            continue
        seen.add(row10["code"])
        out.append((s, row10))
        if len(out) >= k:
            break
    return out


def do_list(level: str | None, limit: int, threshold: float) -> None:
    results, rows10, _ = _context(threshold)
    pending = [rid for rid, (row, score, _r, status) in sorted(results.items())
               if status != MATCHED and (level is None or row["_level"] == level)]
    if limit:
        pending = pending[:limit]
    print(f"# {len(pending)} rows to adjudicate")
    print("# id|grammar_point|category|auto|candidates")
    for rid in pending:
        row, score, auto, status = results[rid]
        auto_code = f"{auto['code']}@{score:.2f}" if auto is not None else "-"
        cat = "/".join(x for x in (row["subcategory"], row["detail"]) if x) or row["category"]
        cands = " ".join(f"{c['code']}@{s:.2f}" for s, c in top_candidates(row, rows10, k=4))
        print(f"{rid}|{row['grammar_point']}|{cat}|{auto_code}|{cands or '-'}")


def do_apply(path: Path, replace: bool, threshold: float, update: bool = False) -> None:
    results, _, by_code = _context(threshold)
    pending = {rid for rid, (_r, _s, _c, status) in results.items() if status != MATCHED}

    with path.open(newline="", encoding="utf-8") as f:
        decisions = list(csv.DictReader(f))

    problems: list[str] = []
    seen: set[int] = set()
    clean: list[dict] = []
    for d in decisions:
        try:
            rid = int(d["id"])
        except (KeyError, ValueError):
            problems.append(f"bad id: {d!r}")
            continue
        if rid in seen:
            problems.append(f"duplicate id {rid}")
            continue
        seen.add(rid)
        if rid not in results:
            problems.append(f"id {rid} is not a 2025 row")
            continue
        chosen = (d.get("chosen_code") or "").strip()
        if chosen.lower() == "none":
            chosen = ""
        if chosen and chosen not in by_code:
            problems.append(f"id {rid}: unknown 2010 code {chosen!r}")
        conf = (d.get("confidence") or "").strip().lower()
        if conf not in {"high", "medium", "low"}:
            problems.append(f"id {rid}: confidence must be high/medium/low, got {conf!r}")
        clean.append({"id": rid, "chosen_code": chosen, "confidence": conf,
                      "rationale": (d.get("rationale") or "").strip()})

    if problems:
        print("REFUSED:", file=sys.stderr)
        for p in problems[:20]:
            print("  " + p, file=sys.stderr)
        raise SystemExit(1)

    existing: list[dict] = []
    if ADJUDICATIONS.exists() and not replace:
        with ADJUDICATIONS.open(newline="", encoding="utf-8") as f:
            existing = list(csv.DictReader(f))
        if update:
            # Revising an existing decision: drop the old rows for these ids.
            revamping = {c["id"] for c in clean}
            existing = [r for r in existing if int(r["id"]) not in revamping]
        else:
            have = {int(r["id"]) for r in existing}
            clean = [c for c in clean if c["id"] not in have]

    merged = existing + clean
    merged.sort(key=lambda r: int(r["id"]))
    ADJUDICATIONS.parent.mkdir(parents=True, exist_ok=True)
    with ADJUDICATIONS.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "chosen_code", "confidence", "rationale"],
                           lineterminator="\n")
        w.writeheader()
        w.writerows(merged)

    covered = {int(r["id"]) for r in merged}
    print(f"appended {len(clean)} decisions; {len(merged)} total; "
          f"still pending: {len(pending - covered)}")


def do_prune(threshold: float) -> None:
    """Drop decisions for rows the scorer now matches on its own.

    A decision on an above-threshold row is dead weight at best and a silent
    conflict at worst (merge prefers the automatic match), so the two are kept
    disjoint.
    """
    results, _, _ = _context(threshold)
    if not ADJUDICATIONS.exists():
        raise SystemExit(f"no {ADJUDICATIONS}")
    with ADJUDICATIONS.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    keep, dropped = [], []
    for r in rows:
        rid = int(r["id"])
        status = results[rid][3] if rid in results else None
        (dropped if status == MATCHED else keep).append(r)
    with ADJUDICATIONS.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "chosen_code", "confidence", "rationale"],
                           lineterminator="\n")
        w.writeheader()
        w.writerows(sorted(keep, key=lambda r: int(r["id"])))
    print(f"pruned {len(dropped)} stale decisions; {len(keep)} remain")
    for r in dropped:
        print(f"  dropped id {r['id']} (now auto-matched)")


def do_check(threshold: float) -> None:
    results, _, by_code = _context(threshold)
    pending = {rid for rid, (_r, _s, _c, status) in results.items() if status != MATCHED}
    if not ADJUDICATIONS.exists():
        raise SystemExit(f"no {ADJUDICATIONS}; nothing adjudicated yet")
    with ADJUDICATIONS.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    have = {int(r["id"]) for r in rows}

    missing = pending - have
    extra = have - pending
    unknown = [r["id"] for r in rows if r["chosen_code"] and r["chosen_code"] not in by_code]
    print(f"below threshold: {len(pending)} | decided: {len(have)}")
    print(f"missing: {len(missing)} | not-below-threshold: {len(extra)} | unknown codes: {len(unknown)}")
    if missing:
        print("  first missing ids:", sorted(missing)[:10])
    if extra:
        print("  first extra ids:", sorted(extra)[:10])
    if unknown:
        print("  unknown:", unknown[:10])
    if missing or extra or unknown:
        raise SystemExit(1)
    print("OK: coverage complete")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--list", action="store_true")
    g.add_argument("--apply", type=Path)
    g.add_argument("--check", action="store_true")
    g.add_argument("--prune", action="store_true")
    g.add_argument("--grep", metavar="WORD", help="search the 2010 bank for WORD")
    ap.add_argument("--level", choices=LEVELS)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--replace", action="store_true")
    ap.add_argument("--update", action="store_true",
                    help="overwrite existing decisions for the given ids")
    ap.add_argument("--threshold", type=float, default=DEFAULT_THRESHOLD)
    args = ap.parse_args()

    if args.grep:
        _rows10 = load_2010(EXTRACTED_DIR)
        seen = set()
        for row in _rows10:
            hay = f"{row['structure']} {row['pattern']} {row['english']}"
            if args.grep in hay and row["code"] not in seen:
                seen.add(row["code"])
                print(f"{row['code']:<10} {row['structure'][:34]:<36} | {row['english'][:34]}")
        if not seen:
            print("(no match)")
    elif args.list:
        do_list(args.level, args.limit, args.threshold)
    elif args.prune:
        do_prune(args.threshold)
    elif args.apply:
        do_apply(args.apply, args.replace, args.threshold, args.update)
    else:
        do_check(args.threshold)


if __name__ == "__main__":
    main()
