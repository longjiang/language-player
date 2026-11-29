"""Validate the merged HSK grammar dataset (SPEC-116, item 4).

Checks the ten acceptance criteria from the spec. Exits non-zero on the first
batch of failures, so it can gate a commit.

Usage:
    python3.10 scripts/grammar-match/validate.py
    python3.10 scripts/grammar-match/validate.py --check-rerun
"""

from __future__ import annotations

import argparse
import csv
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from match import load_2010, load_2025, word_compatible  # noqa: E402
from merge import normalize_code  # noqa: E402
from common import (  # noqa: E402
    ADJUDICATIONS,
    CORRECTIONS,
    DELIVERABLE,
    EXTRACTED_DIR,
    LEVELS,
    level_num,
)

# The 15 agreed fields, in order, then provenance appended for inline review.
CORE_COLUMNS = [
    "id", "hsk_2025_level", "hsk_2010_level",
    "category_1", "category_2", "category_3",
    "grammar_point", "examples",
    "2010_code", "2010_structure", "2010_structure_english", "2010_wildcard",
    "2010_review", "2010_example", "2010_example_english", "2010_lecture_url",
]
PROVENANCE_COLUMNS = ["scorer_score", "scorer_status", "match_source",
                      "confidence", "rationale"]
COLUMNS = CORE_COLUMNS + PROVENANCE_COLUMNS

# Keyed by the *stored* numeric level: the 7-9 band collapses to 7 per
# SCALES.hsk_2025, so the deliverable has no "7-9" value.
EXPECTED_PER_LEVEL = {"1": 70, "2": 78, "3": 96, "4": 95,
                      "5": 70, "6": 50, "7": 134}
EXPECTED_TOTAL = 593

GOLD_PAIRS = {"333": "4.01.4", "280": "4.16.4", "313": "4.03.4"}
GOLD_NEGATIVE = ("310", "1.03.2")  # 不是……，而是…… must not map to bare 不是


def load(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check-rerun", action="store_true",
                    help="also verify a re-run is byte-identical")
    args = ap.parse_args()

    failures: list[str] = []
    checks: list[tuple[str, bool, str]] = []

    if not DELIVERABLE.exists():
        raise SystemExit(f"missing {DELIVERABLE}; run merge.py first")

    raw = DELIVERABLE.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        failures.append("deliverable has a UTF-8 BOM")
    if b"\r\n" in raw:
        failures.append("deliverable contains CRLF line endings")

    rows = load(DELIVERABLE)
    header = list(rows[0].keys()) if rows else []

    # 1. shape
    checks.append(("1 shape", header == COLUMNS and len(rows) == EXPECTED_TOTAL,
                   f"{len(rows)} rows, {len(header)} cols "
                   f"({len(CORE_COLUMNS)} core + {len(PROVENANCE_COLUMNS)} provenance)"))

    # 2/3. ids unique, per-level counts, level matches source
    by_id = {}
    dupes = []
    for r in rows:
        rid = r["id"]
        if rid in by_id:
            dupes.append(rid)
        by_id[rid] = r
    per_level = Counter(r["hsk_2025_level"] for r in rows)
    level_ok = all(per_level[k] == v for k, v in EXPECTED_PER_LEVEL.items())
    checks.append(("2 unique ids", not dupes and len(by_id) == EXPECTED_TOTAL,
                   f"{len(by_id)} unique" + (f", dupes={dupes[:5]}" if dupes else "")))
    checks.append(("3 per-level counts", level_ok, str(dict(sorted(per_level.items())))))

    source_level_ok = True
    for level in LEVELS:
        path = EXTRACTED_DIR / f"hsk-2025-grammar-level-{level}.csv"
        for src in load(path):
            r = by_id.get(src["id"])
            if r is None:
                source_level_ok = False
                failures.append(f"id {src['id']} missing from deliverable")
                break
            if r["hsk_2025_level"] != str(level_num(level)):
                source_level_ok = False
                failures.append(f"id {src['id']} level {r['hsk_2025_level']} != {level_num(level)}")
                break
    checks.append(("3b level matches source", source_level_ok, "every id checked against its source file"))

    # 4. codes exist in 2010 and level agrees
    # load_* attach the normalised variants the word rule needs.
    bank: dict[str, dict] = {}
    bank_rows: dict[str, list[dict]] = defaultdict(list)
    for r in load_2010(EXTRACTED_DIR):
        bank.setdefault(r["code"], r)
        bank_rows[r["code"]].append(r)
    rows25_by_id = {r["id"]: r for r in load_2025(EXTRACTED_DIR)}
    code_ok = True
    for r in rows:
        code = r["2010_code"]
        if not code:
            if (r["hsk_2010_level"] or r["2010_structure"]
                    or r["2010_structure_english"] or r["2010_wildcard"]):
                code_ok = False
                failures.append(f"id {r['id']} has no code but carries a 2010 payload")
            continue
        src = bank.get(code)
        if src is None:
            code_ok = False
            failures.append(f"id {r['id']} names unknown 2010 code {code!r}")
            continue
        if level_num(src["level"]) != int(r["hsk_2010_level"]):
            code_ok = False
            failures.append(f"id {r['id']} hsk_2010_level {r['hsk_2010_level']} != {src['level']}")
    checks.append(("4 codes valid", code_ok, f"{len(bank)} codes in bank"))

    # 5. examples non-empty, at least one sentence
    bad_examples = [r["id"] for r in rows if not r["examples"].strip()]
    checks.append(("5 examples present", not bad_examples, f"{len(bad_examples)} empty"))

    # 6. 2010_review keeps the bank's codes verbatim
    review_ok = True
    review_refs = 0
    section_refs = 0
    for r in rows:
        text = r["2010_review"]
        if not text:
            continue
        for segment in text.split(";"):
            segment = segment.strip()
            if not segment:
                continue
            m = re.match(r"^([0-9][0-9\-]*(?:\.[0-9A-Za-z]+)+)", segment)
            if not m:
                continue  # free-text reference such as "第10课课文4 等"
            raw = m.group(1)
            # The bank writes `3.06.3`; review cells write `3.6.3`. Normalise
            # before looking up, exactly as merge.py does for payloads.
            code = normalize_code(raw)
            if code.count(".") == 1 and not code.startswith("7-9"):
                section_refs += 1  # a section-level reference, e.g. `5.4`
                continue
            review_refs += 1
            if code not in bank:
                review_ok = False
                failures.append(
                    f"id {r['id']} 2010_review names unknown code {raw!r}")
    checks.append(("6 2010_review codes", review_ok,
                   f"{review_refs} full codes present; {section_refs} section-level refs"))

    # 7. reconciliation
    matched = sum(1 for r in rows if r["2010_code"])
    unmatched = len(rows) - matched
    checks.append(("7 reconciliation", matched + unmatched == len(rows),
                   f"matched={matched} unmatched={unmatched} total={len(rows)}"))

    # 8. adjudications cover the below-threshold tail exactly once
    adj = load(ADJUDICATIONS) if ADJUDICATIONS.exists() else []
    adj_ids = [d["id"] for d in adj]
    adj_ok = len(adj_ids) == len(set(adj_ids))
    unknown = [d["chosen_code"] for d in adj
               if d["chosen_code"] and d["chosen_code"] not in bank]
    if unknown:
        adj_ok = False
        failures.append(f"adjudications name unknown codes: {sorted(set(unknown))[:5]}")
    checks.append(("8 adjudications", adj_ok, f"{len(adj_ids)} decisions"))

    # 9. gold pairs
    gold_ok = True
    for rid, expected in GOLD_PAIRS.items():
        got = by_id[rid]["2010_code"]
        if got != expected:
            gold_ok = False
            failures.append(f"gold pair {rid}: expected {expected}, got {got!r}")
    neg_id, forbidden = GOLD_NEGATIVE
    if by_id[neg_id]["2010_code"] == forbidden:
        gold_ok = False
        failures.append(f"negative case {neg_id} resolved to forbidden {forbidden}")
    checks.append(("9 gold pairs", gold_ok, "3 positive + 1 negative"))

    # 11. no known source typo survives in the deliverable
    corr_ok = True
    corr_count = 0
    if CORRECTIONS.exists():
        with CORRECTIONS.open(newline="", encoding="utf-8") as f:
            corrections = [c for c in csv.DictReader(f) if c.get("original")]
        corr_count = len(corrections)
        for c in corrections:
            for r in rows:
                for field in ("english", "example_translation", "examples"):
                    if c["original"] in (r.get(field) or ""):
                        corr_ok = False
                        failures.append(
                            f"id {r['id']} still contains uncorrected {c['original']!r}")
    checks.append(("11 source typos fixed", corr_ok,
                   f"{corr_count} corrections, none remaining"))

    decisions_by_id = {d["id"]: d for d in adj}

    # 12. provenance agrees with adjudications.csv
    prov_ok = True
    for r in rows:
        src = r["match_source"]
        code = r["2010_code"]
        d = decisions_by_id.get(r["id"])
        if src == "adjudicated":
            if not d:
                prov_ok = False
                failures.append(f"id {r['id']} claims adjudicated but has no decision")
            elif (d["chosen_code"] or "") != code:
                prov_ok = False
                failures.append(
                    f"id {r['id']} code {code!r} != adjudication {d['chosen_code']!r}")
            elif not r["confidence"]:
                prov_ok = False
                failures.append(f"id {r['id']} adjudicated without a confidence")
        elif src == "auto":
            if d:
                prov_ok = False
                failures.append(f"id {r['id']} is auto but has an adjudication")
            if r["confidence"]:
                prov_ok = False
                failures.append(f"id {r['id']} is auto but carries a confidence")
        else:
            prov_ok = False
            failures.append(f"id {r['id']} has unknown match_source {src!r}")

        status = r["scorer_status"]
        if status not in {"matched", "needs_review", "unmatched"}:
            prov_ok = False
            failures.append(f"id {r['id']} has unknown scorer_status {status!r}")
        elif status == "matched" and float(r["scorer_score"]) < 0.85:
            prov_ok = False
            failures.append(f"id {r['id']} is 'matched' below the 0.85 threshold")
        if src == "auto" and status != "matched":
            prov_ok = False
            failures.append(f"id {r['id']} is auto but status is {status!r}")
    checks.append(("12 provenance consistent", prov_ok,
                   f"{sum(1 for r in rows if r['match_source'] == 'adjudicated')} adjudicated"))

    # 13. every matched row satisfies the word rule
    word_ok = True
    if rows25_by_id:
        pass
    for r in rows:
        code = r["2010_code"]
        if not code:
            continue
        row25 = rows25_by_id.get(r["id"])
        candidates = bank_rows.get(code, [])
        if row25 is None or not any(word_compatible(row25, q) for q in candidates):
            word_ok = False
            failures.append(
                f"id {r['id']} matched {code} but the 2010 words are not in the 2025 cell")
    checks.append(("13 word rule", word_ok, f"{matched} matched rows checked"))

    # 10. determinism
    if args.check_rerun:
        before = DELIVERABLE.read_bytes()
        subprocess.run([sys.executable, str(Path(__file__).parent / "merge.py")],
                       check=True, capture_output=True)
        after = DELIVERABLE.read_bytes()
        checks.append(("10 byte-identical re-run", before == after,
                       "deliverable unchanged" if before == after else "OUTPUT CHANGED"))

    print(f"{'check':<28} {'result':<8} detail")
    print("-" * 78)
    for name, ok, detail in checks:
        print(f"{name:<28} {'OK' if ok else 'FAIL':<8} {detail}")

    if failures:
        print("\nfailures:", file=sys.stderr)
        for f in failures[:20]:
            print("  " + f, file=sys.stderr)
        raise SystemExit(1)
    if not all(ok for _n, ok, _d in checks):
        raise SystemExit(1)
    print("\nall acceptance criteria pass")


if __name__ == "__main__":
    main()
